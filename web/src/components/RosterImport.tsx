import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { readSheet } from '@/lib/export';
import { fmtDate } from '@/lib/format';
import { useEmployeesDir, useInvalidate, useSites } from '@/lib/hooks';
import { label } from '@/lib/i18n';
import { parseRoster, type Roster } from '@/lib/roster';
import { Alert, Badge, Button, Field, Input, Modal, Select, Spinner } from '@/components/ui';

type Preview = {
  name: string; group_label: string; group: { id: string; code: string; name: string } | null; days: number;
  deviation_count: number; deviations: { day: string; file: string; system: string }[]; suggested_start: string | null;
  match: { id: string; full_name: string; employee_number: string } | null; ambiguous: boolean;
};
/** `target`: '' = create a new employee, 'skip', or an existing employee's id. */
type Choice = { target: string; number: string; name: string };
type Result = { created: number; placed: number; transferred: number; pending: number; unchanged: number; skipped: number };

export function RosterImport({ open, onClose }: { open: boolean; onClose: () => void }) {
  const invalidate = useInvalidate();
  const emps = useEmployeesDir();
  const sites = useSites();
  const [roster, setRoster] = useState<Roster | null>(null);
  const [preview, setPreview] = useState<Preview[]>([]);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [site, setSite] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const reset = () => { setRoster(null); setPreview([]); setChoices([]); setError(''); setResult(null); };
  const close = () => { reset(); onClose(); };
  const set = (i: number, c: Partial<Choice>) => setChoices((cs) => cs.map((x, j) => (j === i ? { ...x, ...c } : x)));

  const onFile = async (f: File) => {
    reset(); setBusy(true);
    try {
      const r = parseRoster(await readSheet(f));
      const p = (await api.post('/api/import/roster/preview', { from: r.from, rows: r.rows })) as { rows: Preview[] };
      const taken = new Set(emps.rows.map((e: any) => e.employee_number));
      let n = 0;
      const nextNumber = () => { let v; do { n++; v = `TMP-${String(n).padStart(3, '0')}`; } while (taken.has(v)); return v; };
      setRoster(r); setPreview(p.rows);
      setChoices(p.rows.map((x) => ({ target: x.group ? x.match?.id ?? '' : 'skip', number: x.match ? '' : nextNumber(), name: x.name })));
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const apply = async () => {
    if (!roster) return;
    setBusy(true); setError('');
    try {
      const rows = roster.rows.map((r, i) => {
        const c = choices[i];
        if (c.target === 'skip') return { ...r, action: 'skip' };
        return c.target ? { ...r, action: 'link', employee_id: c.target } : { ...r, action: 'create', employee_number: c.number, full_name: c.name };
      });
      const res = (await api.post('/api/import/roster/apply', { from: roster.from, rows, site_id: site || null })) as Result;
      setResult(res); invalidate(); toast.success('تم استيراد الجدول');
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const creating = choices.filter((c) => c.target === '').length;
  const deviating = preview.filter((p) => p.deviation_count > 0);
  const numbers = choices.filter((c) => c.target === '').map((c) => c.number.trim());
  const invalid = numbers.some((x) => !x) || new Set(numbers).size !== numbers.length;

  return (
    <Modal open={open} onClose={close} title="استيراد جدول الورديات السنوي" size="xl"
      footer={<>
        <Button variant="secondary" onClick={close}>إغلاق</Button>
        {roster && !result && <Button onClick={apply} loading={busy} disabled={invalid}>اعتماد الاستيراد</Button>}
      </>}>
      <div className="space-y-3">
        <Alert tone="info">
          اختر ملف Excel فيه لكل شهر صف عناوين: Employee ثم Group ثم تواريخ الأيام، والرموز M نهاري وN ليلي وO راحة. تُعرض المعاينة أولًا ولا يُحفظ شيء قبل الاعتماد.
        </Alert>
        <input type="file" accept=".xlsx,.csv" aria-label="اختر ملف الجدول" className="input" disabled={busy || emps.isLoading}
          onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        {error && <Alert tone="danger">{error}</Alert>}
        {busy && !roster && <Spinner />}
        {result && (
          <Alert tone={result.pending ? 'warning' : 'success'} title="تم الاستيراد">
            موظفون جدد: {result.created}، أُضيفوا لمجموعة: {result.placed}، نُقلوا بين المجموعات: {result.transferred}، بلا تغيير: {result.unchanged}، تم تخطيهم: {result.skipped}
            {result.pending > 0 && <div>طلبات نقل بانتظار الاعتماد: {result.pending} (تبويب «نقل الموظفين»)</div>}
          </Alert>
        )}
        {roster && !result && (
          <>
            <div className="text-sm">الفترة من <b>{fmtDate(roster.from)}</b> إلى <b>{fmtDate(roster.to)}</b>، وعدد الموظفين <b className="num">{roster.rows.length}</b></div>
            {roster.problems.length > 0 && (
              <Alert tone="warning" title="تنبيهات من الملف">
                <ul className="list-disc ps-5">{roster.problems.slice(0, 10).map((p, i) => <li key={i}>{p}</li>)}</ul>
                {roster.problems.length > 10 && <div>و{roster.problems.length - 10} تنبيه آخر</div>}
              </Alert>
            )}
            {deviating.length === 0
              ? <Alert tone="success">كل أيام الملف تطابق الجدول الذي يولّده النظام.</Alert>
              : (
                <Alert tone="warning" title="أيام تختلف عن جدول النظام (لن تُستورد، سجّلها كتبديل أو تغطية إن كانت مقصودة)">
                  <ul className="list-disc ps-5">{deviating.map((p) => (
                    <li key={p.name}>{p.name}: {p.deviation_count} يوم، أولها {fmtDate(p.deviations[0].day)} (الملف {label('shift_kind', p.deviations[0].file)}، النظام {label('shift_kind', p.deviations[0].system)})
                      {p.suggested_start && <>. يتطابق كامل الملف إذا كانت بداية دورة {p.group?.name} هي {fmtDate(p.suggested_start)}</>}</li>
                  ))}</ul>
                </Alert>
              )}
            {creating > 0 && emps.rows.length > 0 && (
              <Alert tone="info">سيُنشأ {creating} موظف جديد. إن كان أحدهم مسجلًا باسم مكتوب بطريقة أخرى (بالعربية مثلًا) فاختره من القائمة حتى لا يتكرر.</Alert>
            )}
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full min-w-[820px] text-sm">
                <thead className="bg-surface-2"><tr><th className="th">الاسم في الملف</th><th className="th">المجموعة</th><th className="th">المطابقة</th><th className="th">الموظف في النظام</th><th className="th">الاسم والرقم الوظيفي للجديد</th></tr></thead>
                <tbody>{preview.map((p, i) => (
                  <tr key={p.name} className="border-t border-border">
                    <td className="td font-medium"><bdi>{p.name}</bdi>{p.ambiguous && <div className="text-xs text-warning">يوجد أكثر من موظف بهذا الاسم</div>}</td>
                    <td className="td">{p.group ? p.group.name : <Badge tone="danger">غير معروفة: {p.group_label}</Badge>}</td>
                    <td className="td">{p.group && <Badge tone={p.deviation_count ? 'warning' : 'success'}><span className="num">{p.days - p.deviation_count}</span> من <span className="num">{p.days}</span> يوم</Badge>}</td>
                    <td className="td">
                      <select className="input" aria-label={`الموظف المقابل لـ ${p.name}`} value={choices[i].target} disabled={!p.group} onChange={(e) => set(i, { target: e.target.value })}>
                        <option value="">موظف جديد</option>
                        <option value="skip">تخطي</option>
                        {emps.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </td>
                    <td className="td">
                      {choices[i].target === '' && (
                        <div className="flex gap-2">
                          <Input aria-label={`اسم ${p.name}`} value={choices[i].name} onChange={(e) => set(i, { name: e.target.value })} />
                          <Input aria-label={`الرقم الوظيفي لـ ${p.name}`} className="max-w-[8rem]" dir="ltr" value={choices[i].number} onChange={(e) => set(i, { number: e.target.value })} />
                        </div>
                      )}
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            {creating > 0 && (
              <>
                {invalid && <Alert tone="danger">لكل موظف جديد رقم وظيفي غير مكرر.</Alert>}
                <p className="text-xs text-muted">الأرقام التي تبدأ بـ TMP مؤقتة لأن الملف لا يحتوي أرقامًا وظيفية. اكتب الرقم الحقيقي هنا أو عدّله لاحقًا من ملف الموظف.</p>
                <Field label="موقع الموظفين الجدد (اختياري)">
                  {(id) => <Select id={id} value={site} options={sites.options} placeholder="— بدون —" onChange={(e) => setSite(e.target.value)} />}
                </Field>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
