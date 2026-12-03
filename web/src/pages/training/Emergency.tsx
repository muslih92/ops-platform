import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useEmployeesDir, useList, useOne, useOptions, useSites } from '@/lib/hooks';
import { label, options } from '@/lib/i18n';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { CrudTable } from '@/components/CrudTable';
import { FormModal, type FieldDef } from '@/components/EntityForm';
import { Attachments } from '@/components/Attachments';
import { Alert, Badge, Button, Field, IconButton, KV, Modal, Spinner, Textarea } from '@/components/ui';

const kindTone = (k: string) => (k === 'fire' ? 'danger' : k === 'emergency_shutdown' || k === 'power_failure' ? 'warning' : 'info') as any;

const stepFields: FieldDef[] = [
  { name: 'step_no', label: 'رقم الخطوة', type: 'number', required: true, min: 1, max: 200 },
  { name: 'phase', label: 'المرحلة', type: 'select', required: true, options: options('emergency_phase') },
  { name: 'action', label: 'الإجراء', type: 'textarea', required: true, wide: true },
  { name: 'role', label: 'المسؤول عن التنفيذ', placeholder: 'مثال: مشغل الوردية، مشرف الوردية' },
  { name: 'time_hint', label: 'التوقيت', placeholder: 'مثال: فورًا، خلال دقيقتين' },
  { name: 'critical', label: 'خطوة حرجة (لا يجوز تجاوزها)', type: 'checkbox' },
  { name: 'notes', label: 'ملاحظات', type: 'textarea', wide: true },
];

/** Full view of one emergency plan: steps by phase, files, acknowledgement; managers edit steps and publish. */
export function PlanDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const auth = useAuth();
  const km = auth.can('knowledge.manage');
  const plan = useOne('emergency_plans', id);
  const steps = useList('emergency_steps', { filters: { plan_id: id }, pageSize: 200, sort: 'step_no' });
  const acks = useList('plan_acknowledgements', { filters: { plan_id: id, is_current: true }, pageSize: 300, sort: 'employee_name' }, km);
  const [edit, setEdit] = useState<any>(null);
  const [publishing, setPublishing] = useState(false);
  const [note, setNote] = useState('');
  const ack = useAction(() => api.rpc('plan_acknowledge', { plan_id: id }), { success: 'تم تسجيل اطلاعك على الخطة' });
  const publish = useAction(() => api.rpc<any>('plan_publish', { plan_id: id, note }), { success: 'تم نشر الخطة وإشعار الفريق', onSuccess: () => { setPublishing(false); setNote(''); } });
  const saveStep = useAction(({ row, p }: { row: any; p: any }) => (row?.id ? api.update('emergency_steps', row.id, p) : api.create('emergency_steps', { ...p, plan_id: id })), { success: 'تم حفظ الخطوة' });
  const delStep = useAction((sid: string) => api.archive('emergency_steps', sid), { success: 'تمت إزالة الخطوة' });
  const p: any = plan.data;
  const rows: any[] = steps.data?.rows ?? [];
  const phases = options('emergency_phase');

  return (
    <Modal open onClose={onClose} title={p ? p.title : 'خطة طوارئ'} size="lg"
      footer={p && <>
        {km && <Button variant="secondary" icon={<Send className="h-4 w-4" />} onClick={() => setPublishing(true)}>{p.published_at ? 'نشر نسخة جديدة' : 'نشر الخطة'}</Button>}
        {auth.me?.employee && p.published_at && !p.my_ack && <Button icon={<CheckCircle2 className="h-4 w-4" />} loading={ack.isPending} onClick={() => ack.mutate()}>قرأت الخطة وفهمت دوري</Button>}
        {p.my_ack && <Badge tone="success">تم اطلاعك على النسخة {p.version}</Badge>}
      </>}>
      {!p ? <Spinner /> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={kindTone(p.kind)}>{label('emergency_kind', p.kind)}</Badge>
            <Badge>{p.site_name || 'كل المواقع'}</Badge>
            {p.published_at ? <Badge tone="success">منشورة · النسخة {p.version}</Badge> : <Badge tone="warning">مسودة غير منشورة</Badge>}
            {p.review_due && <Badge tone="warning">تحتاج مراجعة دورية</Badge>}
          </div>
          <Alert tone="info">المنصة للتوثيق والتدريب فقط ولا ترسل أي أوامر للمعدات. نفّذ الإجراءات وفق تعليمات الموقع المعتمدة.</Alert>
          <dl className="grid gap-3 sm:grid-cols-2">
            {p.triggers && <KV label="متى تُفعّل الخطة">{p.triggers}</KV>}
            {p.purpose && <KV label="الهدف والنطاق">{p.purpose}</KV>}
            {p.contacts && <KV label="جهات الاتصال والإبلاغ">{p.contacts}</KV>}
            {p.assembly_point && <KV label="نقطة التجمع">{p.assembly_point}</KV>}
            {p.safety_equipment && <KV label="معدات السلامة">{p.safety_equipment}</KV>}
            {p.published_at && <KV label="آخر نشر">{fmtDateTime(p.published_at)}</KV>}
          </dl>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-semibold">خطوات الإجراء</h3>
              {km && <Button size="sm" variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ step_no: (rows[rows.length - 1]?.step_no ?? 0) + 1, phase: rows[rows.length - 1]?.phase ?? 'immediate' })}>إضافة خطوة</Button>}
            </div>
            {steps.isLoading ? <Spinner /> : rows.length === 0 ? <p className="text-sm text-muted">لم تُضف خطوات بعد.</p> : phases.map((ph) => {
              const list = rows.filter((r) => r.phase === ph.value);
              if (!list.length) return null;
              return (
                <div key={ph.value} className="mb-3">
                  <div className="mb-1 text-sm font-semibold text-muted">{ph.label}</div>
                  <ol className="space-y-2">
                    {list.map((r) => (
                      <li key={r.id} className={`flex gap-3 rounded-lg border p-3 ${r.critical ? 'border-danger/50 bg-danger-soft/40' : 'border-border'}`}>
                        <span className="num flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent/10 font-bold text-accent">{r.step_no}</span>
                        <div className="min-w-0 flex-1">
                          <p className="whitespace-pre-line">{r.action}</p>
                          <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted">
                            {r.role && <span>المسؤول: {r.role}</span>}
                            {r.time_hint && <span>· {r.time_hint}</span>}
                            {r.critical && <Badge tone="danger"><AlertTriangle className="me-1 inline h-3 w-3" />حرجة</Badge>}
                          </div>
                          {r.notes && <p className="mt-1 text-xs text-muted">{r.notes}</p>}
                        </div>
                        {km && <div className="flex shrink-0">
                          <IconButton label="تعديل الخطوة" onClick={() => setEdit(r)}><Pencil className="h-4 w-4" /></IconButton>
                          <IconButton label="إزالة الخطوة" onClick={() => delStep.mutate(r.id)}><Trash2 className="h-4 w-4" /></IconButton>
                        </div>}
                      </li>
                    ))}
                  </ol>
                </div>
              );
            })}
          </div>

          <Attachments entityType="emergency_plan" entityId={id} canUpload={km} canArchive={km} title="ملفات الإجراء (PDF، صور، مخططات)" />

          {km && p.published_at && (
            <div>
              <h3 className="mb-1 font-semibold">من اطلع على النسخة الحالية ({acks.data?.total ?? 0})</h3>
              <p className="text-sm text-muted">{(acks.data?.rows ?? []).map((a: any) => a.employee_name).join('، ') || 'لا أحد بعد.'}</p>
            </div>
          )}
        </div>
      )}
      <FormModal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'تعديل خطوة' : 'إضافة خطوة'} fields={stepFields} initial={edit}
        onSubmit={(payload) => saveStep.mutateAsync({ row: edit, p: payload })} />
      <Modal open={publishing} onClose={() => setPublishing(false)} title="نشر الخطة للفريق" size="sm"
        footer={<><Button variant="secondary" onClick={() => setPublishing(false)}>إلغاء</Button><Button loading={publish.isPending} onClick={() => publish.mutate()}>نشر وإشعار</Button></>}>
        <p className="mb-2 text-sm">سيصل إشعار لكل موظف تنطبق عليه الخطة ليطّلع عليها ويُقرّ بها. {p?.published_at ? 'تزيد رقم النسخة ويُطلب الإقرار من جديد.' : ''}</p>
        <Field label="ملخص التغيير (اختياري)">{(fid) => <Textarea id={fid} value={note} onChange={(e) => setNote(e.target.value)} rows={2} />}</Field>
      </Modal>
    </Modal>
  );
}

export function EmergencyPlans({ onOpen }: { onOpen: (id: string) => void }) {
  const auth = useAuth();
  const sites = useSites();
  const topics = useOptions('kb_topics', { sort: 'name' });
  const km = auth.can('knowledge.manage');
  const mine = useList('emergency_plans', { filters: { my_ack: false, active: true }, pageSize: 50 }, !!auth.me?.employee);
  const pending = (mine.data?.rows ?? []).filter((r: any) => r.published_at);
  return (
    <>
      {pending.length > 0 && (
        <Alert tone="warning" className="mb-3" title={`${pending.length} خطة طوارئ بانتظار اطلاعك`}>
          {pending.map((r: any) => <button key={r.id} className="me-3 underline" onClick={() => onOpen(r.id)}>{r.title}</button>)}
        </Alert>
      )}
      <CrudTable resource="emergency_plans" title="خطة طوارئ" createLabel="خطة جديدة" archiveNoun="الخطة" canWrite={km} defaultSort="title" modalSize="lg"
        searchPlaceholder="ابحث بعنوان الخطة…" onRowClick={(r: any) => onOpen(r.id)}
        filters={[{ key: 'kind', label: 'النوع', options: options('emergency_kind') }, { key: 'site_id', label: 'الموقع', options: sites.options }, { key: 'review_due', label: 'تحتاج مراجعة', type: 'bool' }]}
        newDefaults={{ kind: 'fire', review_every_months: 12, active: true }}
        empty={{ title: 'لا توجد خطط طوارئ بعد', description: km ? 'أضف خطة (مثل الحريق أو التوقف الطارئ) ثم أضف خطواتها وانشرها للفريق.' : undefined }}
        columns={[
          { key: 'title', header: 'الخطة', sortKey: 'title', mobile: 'title', render: (r: any) => <span className="font-medium">{r.title}</span> },
          { key: 'kind', header: 'النوع', render: (r: any) => <Badge tone={kindTone(r.kind)}>{label('emergency_kind', r.kind)}</Badge> },
          { key: 'site_name', header: 'الموقع', render: (r: any) => r.site_name || 'كل المواقع' },
          { key: 'steps_count', header: 'الخطوات', render: (r: any) => <span className="num">{r.steps_count}</span> },
          { key: 'version', header: 'الحالة', sortKey: 'version', render: (r: any) => r.published_at ? <span>النسخة <span className="num">{r.version}</span> · {fmtDate(r.published_at)}</span> : <Badge tone="warning">مسودة</Badge> },
          { key: 'my_ack', header: 'اطلاعي', render: (r: any) => (!r.published_at ? '—' : r.my_ack ? <Badge tone="success">تم</Badge> : <Badge tone="warning">مطلوب</Badge>) },
          ...(km ? [{ key: 'ack_count', header: 'عدد المطلعين', sortKey: 'ack_count', render: (r: any) => <span className="num">{r.ack_count}</span> }] : []),
        ]}
        extraRowActions={(r: any) => <IconButton label="عرض الخطوات" onClick={() => onOpen(r.id)}><ClipboardList className="h-4 w-4" /></IconButton>}
        fields={[
          { name: 'title', label: 'عنوان الخطة', required: true, maxLength: 200, wide: true },
          { name: 'kind', label: 'نوع الحالة', type: 'select', required: true, options: options('emergency_kind') },
          { name: 'site_id', label: 'الموقع (اتركه فارغًا لكل المواقع)', type: 'select', options: sites.options },
          { name: 'topic_id', label: 'النظام أو المعدة المرتبطة', type: 'select', options: topics.options },
          { name: 'triggers', label: 'متى تُفعّل الخطة (العلامات والإنذارات)', type: 'textarea', wide: true },
          { name: 'purpose', label: 'الهدف والنطاق', type: 'textarea', wide: true },
          { name: 'contacts', label: 'جهات الاتصال والإبلاغ', type: 'textarea' },
          { name: 'assembly_point', label: 'نقطة التجمع' },
          { name: 'safety_equipment', label: 'معدات السلامة المطلوبة', type: 'textarea' },
          { name: 'review_every_months', label: 'مراجعة الخطة كل (شهر)', type: 'number', min: 1, max: 60 },
          { name: 'last_reviewed_at', label: 'تاريخ آخر مراجعة', type: 'date' },
          { name: 'active', label: 'فعّالة', type: 'checkbox' },
        ]} />
    </>
  );
}

export function EmergencyExercises() {
  const auth = useAuth();
  const sites = useSites();
  const emps = useEmployeesDir();
  const plans = useOptions('emergency_plans', { label: (r) => r.title, sort: 'title' });
  const groups = useOptions('shift_groups', { label: (r) => r.name || r.code, sort: 'code' });
  const km = auth.can('knowledge.manage');
  return (
    <>
      <Alert tone="info" className="mb-3">خطط تمرينًا دوريًا لكل مجموعة (A/B/C/D) على خطط الطوارئ، ثم وثّق التنفيذ وزمن الاستجابة والملاحظات والإجراءات التصحيحية.</Alert>
      <CrudTable resource="emergency_exercises" title="تمرين طوارئ" createLabel="جدولة تمرين" archiveNoun="التمرين" canWrite={km} defaultSort="-planned_date" modalSize="lg"
        filters={[
          { key: 'status', label: 'الحالة', options: options('exercise_status') },
          { key: 'group_id', label: 'المجموعة', options: groups.options },
          { key: 'plan_id', label: 'الخطة', options: plans.options },
          { key: 'is_late', label: 'متأخر', type: 'bool' },
        ]}
        newDefaults={{ status: 'planned', kind: 'tabletop' }}
        columns={[
          { key: 'planned_date', header: 'التاريخ', sortKey: 'planned_date', render: (r: any) => <span className={r.is_late ? 'font-semibold text-danger' : ''}>{fmtDate(r.done_date || r.planned_date)}</span> },
          { key: 'plan_title', header: 'الخطة', mobile: 'title', render: (r: any) => <div><div className="font-medium">{r.plan_title || 'تمرين عام'}</div><div className="text-xs text-muted">{label('exercise_kind', r.kind)}</div></div> },
          { key: 'group_code', header: 'المجموعة', sortKey: 'group_code', render: (r: any) => r.group_code || '—' },
          { key: 'site_name', header: 'الموقع', render: (r: any) => r.site_name || '—' },
          { key: 'participants_count', header: 'المشاركون', render: (r: any) => <span className="num" title={(r.participant_names || []).join('، ')}>{r.participants_count}</span> },
          { key: 'response_minutes', header: 'زمن الاستجابة', render: (r: any) => (r.response_minutes != null ? <span className="num">{r.response_minutes} د</span> : '—') },
          { key: 'status', header: 'الحالة', sortKey: 'status', render: (r: any) => <div className="flex flex-wrap gap-1"><Badge tone={r.status === 'done' ? 'success' : r.status === 'cancelled' ? 'neutral' : 'info'}>{label('exercise_status', r.status)}</Badge>{r.result && <Badge tone={r.result === 'fail' || r.result === 'needs_improvement' ? 'warning' : 'success'}>{label('exercise_result', r.result)}</Badge>}{r.is_late && <Badge tone="danger">متأخر</Badge>}</div> },
        ]}
        fields={[
          { name: 'plan_id', label: 'خطة الطوارئ', type: 'select', options: plans.options },
          { name: 'kind', label: 'نوع التمرين', type: 'select', required: true, options: options('exercise_kind') },
          { name: 'group_id', label: 'المجموعة', type: 'select', options: groups.options },
          { name: 'site_id', label: 'الموقع', type: 'select', options: sites.options },
          { name: 'planned_date', label: 'التاريخ المخطط', type: 'date', required: true },
          { name: 'status', label: 'الحالة', type: 'select', required: true, options: options('exercise_status') },
          { name: 'done_date', label: 'تاريخ التنفيذ', type: 'date', show: (v) => v.status === 'done', required: true },
          { name: 'participant_ids', label: 'المشاركون', type: 'multiselect', options: emps.options, wide: true },
          { name: 'duration_minutes', label: 'مدة التمرين (دقيقة)', type: 'number', min: 1, max: 1440, show: (v) => v.status === 'done' },
          { name: 'response_minutes', label: 'زمن الاستجابة (دقيقة)', type: 'number', min: 0, show: (v) => v.status === 'done' },
          { name: 'result', label: 'التقييم', type: 'select', options: options('exercise_result'), show: (v) => v.status === 'done' },
          { name: 'observations', label: 'الملاحظات', type: 'textarea', wide: true },
          { name: 'corrective_actions', label: 'الإجراءات التصحيحية', type: 'textarea', wide: true },
        ]} />
    </>
  );
}
