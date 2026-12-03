import { useEffect, useRef, useState } from 'react';
import { Archive, Download, FileUp, ListOrdered, Paperclip, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useList, useOptions, useSites } from '@/lib/hooks';
import { label, options } from '@/lib/i18n';
import { downloadTemplate, parseTrainingFile, type ImportData } from '@/lib/trainingImport';
import { CrudTable } from '@/components/CrudTable';
import { DataTable } from '@/components/DataTable';
import { Attachments } from '@/components/Attachments';
import { Alert, Badge, Button, Card, Checkbox, Field, IconButton, Input, Modal, Select, Spinner, Textarea } from '@/components/ui';

// ---------------------------------------------------------------- Library (systems, equipment, tasks)
export function Library({ onPractice }: { onPractice?: (topic: { id: string; name: string }) => void }) {
  const auth = useAuth();
  const sites = useSites();
  const skills = useOptions('skills', { sort: 'name' });
  const topics = useOptions('kb_topics', { label: (r) => `${r.name}${r.code ? ` (${r.code})` : ''}`, sort: 'name' });
  const km = auth.can('knowledge.manage');
  const [files, setFiles] = useState<any>(null);
  return (
    <>
      <CrudTable resource="kb_topics" title="عنصر" createLabel="إضافة نظام أو معدة" archiveNoun="العنصر" canWrite={km} defaultSort="name" modalSize="lg"
        searchPlaceholder="ابحث بالاسم أو الرمز…"
        filters={[{ key: 'kind', label: 'النوع', options: options('kb_kind') }, { key: 'parent_id', label: 'يتبع', options: topics.options }, { key: 'site_id', label: 'الموقع', options: sites.options }]}
        newDefaults={{ kind: 'equipment', sort_order: 0 }}
        empty={{ title: 'المكتبة فارغة', description: 'أضف الأنظمة والمعدات والمهام التشغيلية، ثم اربط بها الأسئلة وخطط الطوارئ.' }}
        columns={[
          { key: 'name', header: 'الاسم', sortKey: 'name', mobile: 'title', render: (r: any) => <div><div className="font-medium">{r.name} {r.code && <span className="text-xs text-muted">({r.code})</span>}</div>{r.parent_name && <div className="text-xs text-muted">يتبع: {r.parent_name}</div>}</div> },
          { key: 'kind', header: 'النوع', sortKey: 'kind', render: (r: any) => <Badge>{label('kb_kind', r.kind)}</Badge> },
          { key: 'site_name', header: 'الموقع', render: (r: any) => r.site_name || 'كل المواقع' },
          { key: 'quantity', header: 'العدد', render: (r: any) => (r.quantity != null ? <span className="num">{r.quantity}</span> : '—') },
          { key: 'key_points', header: 'أهم النقاط', render: (r: any) => <span className="line-clamp-2 max-w-xs text-sm">{r.key_points || '—'}</span> },
          { key: 'question_count', header: 'الأسئلة', sortKey: 'question_count', render: (r: any) => <span className="num">{r.question_count}</span> },
        ]}
        extraRowActions={(r: any) => <>
          {onPractice && r.question_count > 0 && <Button size="sm" variant="secondary" onClick={() => onPractice({ id: r.id, name: r.name })}>تمرّن</Button>}
          <IconButton label="الملفات والصور" onClick={() => setFiles(r)}><Paperclip className="h-4 w-4" /></IconButton>
        </>}
        fields={[
          { name: 'kind', label: 'النوع', type: 'select', required: true, options: options('kb_kind') },
          { name: 'name', label: 'الاسم', required: true, maxLength: 200 },
          { name: 'code', label: 'الرمز أو رقم المعدة' },
          { name: 'parent_id', label: 'يتبع نظام / معدة', type: 'select', options: topics.options },
          { name: 'site_id', label: 'الموقع (فارغ = كل المواقع)', type: 'select', options: sites.options },
          { name: 'quantity', label: 'العدد', type: 'number', min: 0 },
          { name: 'description', label: 'الوصف وطريقة العمل', type: 'textarea', wide: true },
          { name: 'key_points', label: 'أهم النقاط والتحذيرات للمشغل', type: 'textarea', wide: true },
          { name: 'skill_ids', label: 'المهارات المرتبطة', type: 'multiselect', options: skills.options, wide: true },
        ]} />
      {files && <Modal open onClose={() => setFiles(null)} title={`ملفات: ${files.name}`}>
        {files.description && <p className="mb-2 whitespace-pre-line text-sm">{files.description}</p>}
        {files.key_points && <Alert tone="warning" className="mb-3" title="أهم النقاط">{files.key_points}</Alert>}
        <Attachments entityType="kb_topic" entityId={files.id} canUpload={km} canArchive={km} title="الكتيبات والصور والمخططات" />
      </Modal>}
    </>
  );
}

// ---------------------------------------------------------------- Question bank
const lines = (a?: string[] | null) => (a || []).join('\n');
const splitLines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

function QuestionModal({ row, onClose }: { row: any; onClose: () => void }) {
  const topics = useOptions('kb_topics', { sort: 'name' });
  const skills = useOptions('skills', { sort: 'name' });
  const plans = useOptions('emergency_plans', { label: (r) => r.title, sort: 'title' });
  const [v, setV] = useState<any>(() => ({
    qtype: row?.qtype || 'mcq', prompt: row?.prompt || '', choicesText: lines(row?.choices), correct: (row?.correct || []) as number[],
    model_answer: row?.model_answer || '', explanation: row?.explanation || '', difficulty: String(row?.difficulty || 2),
    topic_id: row?.topic_id || '', skill_id: row?.skill_id || '', emergency_plan_id: row?.emergency_plan_id || '', active: row?.active ?? true,
  }));
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string, x: any) => setV((s: any) => ({ ...s, [k]: x }));
  const choices = v.qtype === 'mcq' ? splitLines(v.choicesText) : v.qtype === 'true_false' ? ['صح', 'خطأ'] : [];
  const save = useAction(() => {
    const p = {
      qtype: v.qtype, prompt: v.prompt, choices, correct: v.qtype === 'open' ? [] : v.correct.filter((i: number) => i < choices.length),
      model_answer: v.model_answer || null, explanation: v.explanation || null, difficulty: Number(v.difficulty),
      topic_id: v.topic_id || null, skill_id: v.skill_id || null, emergency_plan_id: v.emergency_plan_id || null, active: v.active,
    };
    return row?.id ? api.update('quiz_questions', row.id, p) : api.create('quiz_questions', p);
  }, { success: 'تم حفظ السؤال', onSuccess: onClose });
  const submit = () => {
    setErr(null);
    if (v.prompt.trim().length < 5) return setErr('اكتب نص السؤال');
    if (v.qtype !== 'open' && !v.correct.length) return setErr('حدد الإجابة الصحيحة');
    if (v.qtype === 'open' && !v.model_answer.trim()) return setErr('اكتب الإجابة النموذجية');
    save.mutate(undefined, { onError: (e: any) => setErr(e.message) });
  };
  return (
    <Modal open onClose={onClose} title={row?.id ? 'تعديل سؤال' : 'سؤال جديد'} size="lg"
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button loading={save.isPending} onClick={submit}>حفظ</Button></>}>
      {err && <Alert tone="danger" className="mb-3">{err}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="نوع السؤال" required>{(id) => <Select id={id} value={v.qtype} onChange={(e) => { set('qtype', e.target.value); set('correct', []); }} options={options('question_type')} />}</Field>
        <Field label="الصعوبة">{(id) => <Select id={id} value={v.difficulty} onChange={(e) => set('difficulty', e.target.value)} options={options('question_difficulty')} />}</Field>
        <Field label="نص السؤال" required className="sm:col-span-2">{(id) => <Textarea id={id} value={v.prompt} onChange={(e) => set('prompt', e.target.value)} rows={3} />}</Field>
        {v.qtype === 'mcq' && (
          <Field label="الخيارات (كل خيار في سطر)" required className="sm:col-span-2">{(id) => <Textarea id={id} value={v.choicesText} onChange={(e) => set('choicesText', e.target.value)} rows={5} />}</Field>
        )}
        {v.qtype !== 'open' && (
          <div className="sm:col-span-2">
            <div className="label">الإجابة الصحيحة{v.qtype === 'mcq' ? ' (يمكن اختيار أكثر من إجابة)' : ''}</div>
            <div className="mt-1 space-y-1">
              {choices.length === 0 ? <p className="text-sm text-muted">اكتب الخيارات أولًا.</p> : choices.map((c, i) => (
                <Checkbox key={i} label={`${i + 1}. ${c}`} checked={v.correct.includes(i)}
                  onChange={(on) => set('correct', v.qtype === 'true_false' ? (on ? [i] : []) : on ? [...v.correct, i] : v.correct.filter((x: number) => x !== i))} />
              ))}
            </div>
          </div>
        )}
        {v.qtype === 'open' && (
          <Field label="الإجابة النموذجية" required className="sm:col-span-2">{(id) => <Textarea id={id} value={v.model_answer} onChange={(e) => set('model_answer', e.target.value)} rows={4} />}</Field>
        )}
        <Field label="الشرح (يظهر بعد الإجابة)" className="sm:col-span-2">{(id) => <Textarea id={id} value={v.explanation} onChange={(e) => set('explanation', e.target.value)} rows={2} />}</Field>
        <Field label="النظام / المعدة">{(id) => <Select id={id} value={v.topic_id} onChange={(e) => set('topic_id', e.target.value)} options={topics.options} placeholder="—" />}</Field>
        <Field label="المهارة المرتبطة">{(id) => <Select id={id} value={v.skill_id} onChange={(e) => set('skill_id', e.target.value)} options={skills.options} placeholder="—" />}</Field>
        <Field label="خطة الطوارئ المرتبطة">{(id) => <Select id={id} value={v.emergency_plan_id} onChange={(e) => set('emergency_plan_id', e.target.value)} options={plans.options} placeholder="—" />}</Field>
        <div className="self-end pb-2"><Checkbox label="فعّال (يظهر في التمارين)" checked={v.active} onChange={(x) => set('active', x)} /></div>
      </div>
    </Modal>
  );
}

export function QuestionBank() {
  const topics = useOptions('kb_topics', { sort: 'name' });
  const [edit, setEdit] = useState<any>(null);
  const arch = useAction((id: string) => api.archive('quiz_questions', id), { success: 'تمت أرشفة السؤال' });
  return (
    <>
      <DataTable resource="quiz_questions" defaultSort="-created_at" archivedToggle searchPlaceholder="ابحث في نص السؤال أو الموضوع…"
        toolbar={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({})}>سؤال جديد</Button>}
        filters={[
          { key: 'topic_id', label: 'الموضوع', options: topics.options },
          { key: 'qtype', label: 'النوع', options: options('question_type') },
          { key: 'difficulty', label: 'الصعوبة', options: options('question_difficulty') },
          { key: 'active', label: 'فعّال', type: 'bool' },
        ]}
        empty={{ title: 'لا توجد أسئلة بعد', description: 'أضف الأسئلة يدويًا أو استوردها من قالب Excel.' }}
        onRowClick={(r: any) => !r.archived_at && setEdit(r)}
        columns={[
          { key: 'prompt', header: 'السؤال', mobile: 'title', render: (r: any) => <div className="min-w-[240px]"><div className="line-clamp-2">{r.prompt}</div>{!r.active && <Badge tone="neutral">موقوف</Badge>}</div> },
          { key: 'qtype', header: 'النوع', render: (r: any) => label('question_type', r.qtype) },
          { key: 'topic_name', header: 'الموضوع', sortKey: 'topic_name', render: (r: any) => r.topic_name || '—' },
          { key: 'difficulty', header: 'الصعوبة', sortKey: 'difficulty', render: (r: any) => label('question_difficulty', r.difficulty) },
          { key: 'attempts', header: 'الإجابات', sortKey: 'attempts', render: (r: any) => <span className="num">{r.attempts}</span> },
          { key: 'accuracy', header: 'نسبة الصواب', sortKey: 'accuracy', render: (r: any) => (r.accuracy != null ? <span className={`num ${r.accuracy < 60 ? 'font-semibold text-danger' : ''}`}>{r.accuracy}%</span> : '—') },
        ]}
        rowActions={(r: any) => !r.archived_at && <>
          <IconButton label="تعديل" onClick={() => setEdit(r)}><Pencil className="h-4 w-4" /></IconButton>
          <IconButton label="أرشفة" onClick={() => arch.mutate(r.id)}><Archive className="h-4 w-4" /></IconButton>
        </>} />
      {edit && <QuestionModal row={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

// ---------------------------------------------------------------- Mental-simulation scenarios
function StepsModal({ scenario, onClose }: { scenario: any; onClose: () => void }) {
  const q = useList('drill_steps', { filters: { scenario_id: scenario.id }, pageSize: 100, sort: 'step_no' });
  const rows: any[] = q.data?.rows ?? [];
  const blank = () => ({ step_no: (rows[rows.length - 1]?.step_no ?? 0) + 1, situation: '', prompt: '', choicesText: '', correct: 0, explanation: '', critical: false });
  const [f, setF] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const save = useAction(() => {
    const p = { scenario_id: scenario.id, step_no: Number(f.step_no), situation: f.situation || null, prompt: f.prompt, choices: splitLines(f.choicesText), correct: Number(f.correct), explanation: f.explanation || null, critical: f.critical };
    return f.id ? api.update('drill_steps', f.id, p) : api.create('drill_steps', p);
  }, { success: 'تم حفظ الخطوة', onSuccess: () => setF(null) });
  const del = useAction((id: string) => api.archive('drill_steps', id), { success: 'تمت إزالة الخطوة' });
  const choices = f ? splitLines(f.choicesText) : [];
  return (
    <Modal open onClose={onClose} title={`خطوات السيناريو: ${scenario.title}`} size="lg"
      footer={f ? <><Button variant="secondary" onClick={() => setF(null)}>رجوع</Button><Button loading={save.isPending} onClick={() => { setErr(null); save.mutate(undefined, { onError: (e: any) => setErr(e.message) }); }}>حفظ الخطوة</Button></>
        : <Button icon={<Plus className="h-4 w-4" />} onClick={() => setF(blank())}>إضافة خطوة</Button>}>
      {!f ? (q.isLoading ? <Spinner /> : (
        <div className="space-y-2">
          <p className="rounded-lg bg-surface-2 p-3 text-sm"><span className="font-semibold">الموقف الافتتاحي: </span>{scenario.situation}</p>
          {rows.length === 0 && <p className="text-sm text-muted">أضف خطوات: كل خطوة تصف تطور الموقف ثم تسأل المشغل عن قراره.</p>}
          {rows.map((r) => (
            <div key={r.id} className="flex gap-2 rounded-lg border border-border p-3">
              <span className="num font-bold text-accent">{r.step_no}</span>
              <div className="min-w-0 flex-1 text-sm">
                {r.situation && <p className="text-muted">{r.situation}</p>}
                <p className="font-medium">{r.prompt} {r.critical && <Badge tone="danger">حرجة</Badge>}</p>
                <p className="text-xs text-success">الصحيح: {(r.choices || [])[r.correct]}</p>
              </div>
              <IconButton label="تعديل" onClick={() => setF({ ...r, choicesText: lines(r.choices) })}><Pencil className="h-4 w-4" /></IconButton>
              <IconButton label="إزالة" onClick={() => del.mutate(r.id)}><Trash2 className="h-4 w-4" /></IconButton>
            </div>
          ))}
        </div>
      )) : (
        <div className="grid gap-3">
          {err && <Alert tone="danger">{err}</Alert>}
          <Field label="رقم الخطوة">{(id) => <Input id={id} type="number" min={1} value={f.step_no} onChange={(e) => setF({ ...f, step_no: e.target.value })} />}</Field>
          <Field label="تطور الموقف (اختياري)" hint="مثال: ارتفع الضغط وظهر إنذار جديد">{(id) => <Textarea id={id} value={f.situation || ''} onChange={(e) => setF({ ...f, situation: e.target.value })} rows={2} />}</Field>
          <Field label="السؤال" required>{(id) => <Input id={id} value={f.prompt} onChange={(e) => setF({ ...f, prompt: e.target.value })} placeholder="ما إجراؤك الآن؟" />}</Field>
          <Field label="الخيارات (كل خيار في سطر)" required>{(id) => <Textarea id={id} value={f.choicesText} onChange={(e) => setF({ ...f, choicesText: e.target.value })} rows={4} />}</Field>
          <Field label="الخيار الصحيح">{(id) => <Select id={id} value={String(f.correct)} onChange={(e) => setF({ ...f, correct: e.target.value })} options={choices.map((c, i) => ({ value: String(i), label: `${i + 1}. ${c}` }))} />}</Field>
          <Field label="الشرح بعد القرار">{(id) => <Textarea id={id} value={f.explanation || ''} onChange={(e) => setF({ ...f, explanation: e.target.value })} rows={2} />}</Field>
          <Checkbox label="خطوة حرجة (الخطأ فيها خطأ جسيم)" checked={!!f.critical} onChange={(x) => setF({ ...f, critical: x })} />
        </div>
      )}
    </Modal>
  );
}

export function ScenarioManager() {
  const topics = useOptions('kb_topics', { sort: 'name' });
  const skills = useOptions('skills', { sort: 'name' });
  const plans = useOptions('emergency_plans', { label: (r) => r.title, sort: 'title' });
  const [steps, setSteps] = useState<any>(null);
  return (
    <>
      <CrudTable resource="drill_scenarios" title="سيناريو" createLabel="سيناريو جديد" archiveNoun="السيناريو" canWrite defaultSort="title" modalSize="lg"
        newDefaults={{ difficulty: 2, est_minutes: 5, active: true }}
        empty={{ title: 'لا توجد سيناريوهات بعد', description: 'السيناريو موقف يتطور خطوة بخطوة (مثل حريق أو توقف طارئ) ويختار المشغل قراره في كل خطوة.' }}
        columns={[
          { key: 'title', header: 'السيناريو', sortKey: 'title', mobile: 'title', render: (r: any) => <div><div className="font-medium">{r.title}</div><div className="line-clamp-1 text-xs text-muted">{r.situation}</div></div> },
          { key: 'plan_title', header: 'خطة الطوارئ', render: (r: any) => r.plan_title || '—' },
          { key: 'steps_count', header: 'الخطوات', render: (r: any) => <span className={`num ${r.steps_count === 0 ? 'text-danger' : ''}`}>{r.steps_count}</span> },
          { key: 'runs_count', header: 'مرات التنفيذ', sortKey: 'runs_count', render: (r: any) => <span className="num">{r.runs_count}</span> },
          { key: 'active', header: 'الحالة', render: (r: any) => (r.active ? <Badge tone="success">فعّال</Badge> : <Badge>موقوف</Badge>) },
        ]}
        extraRowActions={(r: any) => <IconButton label="الخطوات" onClick={() => setSteps(r)}><ListOrdered className="h-4 w-4" /></IconButton>}
        fields={[
          { name: 'title', label: 'العنوان', required: true, maxLength: 200, wide: true },
          { name: 'situation', label: 'الموقف الافتتاحي', type: 'textarea', required: true, wide: true, hint: 'صف المكان والوقت وما يلاحظه المشغل' },
          { name: 'emergency_plan_id', label: 'خطة الطوارئ المرتبطة', type: 'select', options: plans.options },
          { name: 'topic_id', label: 'النظام / المعدة', type: 'select', options: topics.options },
          { name: 'skill_id', label: 'المهارة', type: 'select', options: skills.options },
          { name: 'difficulty', label: 'الصعوبة', type: 'select', options: options('question_difficulty') },
          { name: 'est_minutes', label: 'المدة التقديرية (دقيقة)', type: 'number', min: 1, max: 120 },
          { name: 'active', label: 'فعّال', type: 'checkbox' },
        ]}
        toPayload={(p) => ({ ...p, difficulty: p.difficulty ? Number(p.difficulty) : 2 })} />
      {steps && <StepsModal scenario={steps} onClose={() => setSteps(null)} />}
    </>
  );
}

// ---------------------------------------------------------------- Import
export function ImportContent() {
  const input = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<ImportData | null>(null);
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<any>(null);
  const run = useAction(() => api.rpc('knowledge_import', { data }), { success: 'تم الاستيراد', onSuccess: (r) => { setResult(r); setData(null); } });
  useEffect(() => { setResult(null); }, [data]);
  const read = async (f: File) => {
    setErr(null); setName(f.name);
    try { setData(await parseTrainingFile(f)); } catch (e: any) { setErr('تعذرت قراءة الملف: ' + e.message); }
  };
  const total = data ? data.topics.length + data.questions.length + data.plans.length + data.scenarios.length : 0;
  return (
    <Card title="استيراد المحتوى دفعة واحدة">
      <ol className="mb-4 list-decimal space-y-1 ps-5 text-sm">
        <li>نزّل القالب، وفيه أربع أوراق: المكتبة، الأسئلة، خطط الطوارئ، التشغيل الذهني (مع أمثلة).</li>
        <li>املأ ما يتوفر لديك واحذف الأمثلة. في خطط الطوارئ والتشغيل الذهني كل صف خطوة، واكتب العنوان في أول صف فقط.</li>
        <li>ارفع الملف وراجع الأعداد ثم اضغط استيراد. الخطط تُستورد كمسودة، وانشرها من تبويب خطط الطوارئ بعد مراجعتها.</li>
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => downloadTemplate()}>تنزيل القالب</Button>
        <input ref={input} type="file" accept=".xlsx,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) read(f); e.target.value = ''; }} />
        <Button icon={<FileUp className="h-4 w-4" />} onClick={() => input.current?.click()}>اختيار ملف</Button>
      </div>
      {err && <Alert tone="danger" className="mt-3">{err}</Alert>}
      {data && (
        <div className="mt-4">
          <p className="mb-2 text-sm">الملف: <span className="font-medium">{name}</span></p>
          <div className="mb-3 flex flex-wrap gap-2">
            <Badge>عناصر المكتبة: {data.topics.length}</Badge><Badge>الأسئلة: {data.questions.length}</Badge>
            <Badge>خطط الطوارئ: {data.plans.length} ({data.plans.reduce((n, p) => n + p.steps.length, 0)} خطوة)</Badge>
            <Badge>سيناريوهات: {data.scenarios.length}</Badge>
          </div>
          {total === 0 ? <Alert tone="warning">لم يُعثر على بيانات. تأكد من أسماء الأوراق كما في القالب.</Alert>
            : <Button loading={run.isPending} onClick={() => run.mutate()}>استيراد {total} عنصرًا</Button>}
        </div>
      )}
      {result && <Alert tone="success" className="mt-3">أُضيف: {result.topics} عنصر مكتبة، {result.questions} سؤال، {result.plans} خطة، {result.scenarios} سيناريو.</Alert>}
    </Card>
  );
}
