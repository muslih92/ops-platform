import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BrainCircuit, CalendarCheck, Flame, Play, RefreshCw, RotateCcw, Siren, Target, Trophy } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useList, useOptions, useRpc, useSites } from '@/lib/hooks';
import { label } from '@/lib/i18n';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { DataTable } from '@/components/DataTable';
import { Alert, Badge, Button, Card, EmptyState, IconButton, PageHeader, Progress, Select, Skeleton, StatCard, Tabs } from '@/components/ui';
import { QuizRunner, type PracticeMode } from './training/QuizRunner';
import { DrillPlayer } from './training/DrillPlayer';
import { EmergencyExercises, EmergencyPlans, PlanDetail } from './training/Emergency';
import { ImportContent, Library, QuestionBank, ScenarioManager } from './training/Content';

// ---------------------------------------------------------------- My practice
function MyPractice({ start, openPlan, goDrills }: { start: (m: PracticeMode) => void; openPlan: (id: string) => void; goDrills: () => void }) {
  const auth = useAuth();
  const emp = auth.me?.employee?.id;
  const sum = useRpc<any>('training_summary', {}, !!emp);
  const topics = useOptions('kb_topics', { sort: 'name' });
  const [topic, setTopic] = useState('');
  const plans = useList('development_plans', { filters: { employee_id: emp, is_auto: true }, pageSize: 10, sort: 'end_date' }, !!emp);
  if (!emp) return <Alert tone="info">التمرين الشخصي متاح للموظفين المرتبطة حساباتهم بملف موظف. يمكنك إدارة المحتوى من التبويبات الأخرى.</Alert>;
  if (sum.isLoading) return <Skeleton className="h-40" />;
  const s = sum.data || {};
  const dueToday = (s.due_now ?? 0) + Math.min(s.new_available ?? 0, 5);
  const openPlans = (plans.data?.rows ?? []).filter((p: any) => p.status !== 'completed');
  return (
    <div className="space-y-4">
      {(s.pending_acks ?? []).length > 0 && (
        <Alert tone="warning" title="خطط طوارئ بانتظار اطلاعك">
          {s.pending_acks.map((p: any) => <button key={p.id} className="me-3 underline" onClick={() => openPlan(p.id)}>{p.title}</button>)}
        </Alert>
      )}
      <Card>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold">تمرين اليوم</h2>
            <p className="text-sm text-muted">
              {s.answered_today > 0 ? `أجبت اليوم على ${s.answered_today} سؤال. ` : ''}
              {dueToday === 0 ? 'لا توجد أسئلة مستحقة الآن. عد غدًا أو تمرّن على موضوع.'
                : `${s.due_now ? `لديك ${s.due_now} سؤال للمراجعة${s.new_available ? ' وأسئلة جديدة' : ''}` : 'أسئلة جديدة بانتظارك'}. خمس دقائق تكفي.`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button icon={<Play className="h-4 w-4" />} disabled={dueToday === 0} onClick={() => start({ mode: 'daily', title: 'تمرين اليوم' })}>ابدأ تمرين اليوم</Button>
            <Button variant="secondary" icon={<RotateCcw className="h-4 w-4" />} onClick={() => start({ mode: 'review', title: 'مراجعة أخطائي' })}>راجع أخطائي</Button>
            <Button variant="secondary" icon={<BrainCircuit className="h-4 w-4" />} onClick={goDrills}>تشغيل ذهني</Button>
          </div>
        </div>
      </Card>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,170px),1fr))] gap-3">
        <StatCard label="أيام متتالية" value={s.streak_days ?? 0} icon={<Flame className="h-5 w-5" />} tone={s.streak_days >= 3 ? 'success' : 'neutral'} />
        <StatCard label="نسبة الصواب (30 يومًا)" value={s.accuracy_30d != null ? `${s.accuracy_30d}%` : '—'} icon={<Target className="h-5 w-5" />} tone={s.accuracy_30d == null ? 'neutral' : s.accuracy_30d >= 85 ? 'success' : s.accuracy_30d < 70 ? 'warning' : 'info'} hint={`${s.attempts_30d ?? 0} إجابة`} />
        <StatCard label="أسئلة متقنة" value={`${s.mastered ?? 0}/${s.cards ?? 0}`} icon={<Trophy className="h-5 w-5" />} tone="info" />
        <StatCard label="تشغيل ذهني (30 يومًا)" value={s.drills_30d ?? 0} icon={<BrainCircuit className="h-5 w-5" />} hint={s.drill_avg_30d != null ? `متوسط ${s.drill_avg_30d}%` : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="تمرّن على موضوع">
          <div className="flex gap-2">
            <Select aria-label="الموضوع" value={topic} onChange={(e) => setTopic(e.target.value)} options={topics.options} placeholder="اختر نظامًا أو معدة" />
            <Button disabled={!topic} onClick={() => start({ mode: 'topic', topic_id: topic, title: `تمرين: ${topics.options.find((o) => o.value === topic)?.label}` })}>ابدأ</Button>
          </div>
          {(s.weak_topics ?? []).length > 0 && (
            <div className="mt-4">
              <div className="mb-2 text-sm font-semibold">مواضيع تحتاج تقوية</div>
              <ul className="space-y-2">
                {s.weak_topics.map((w: any) => (
                  <li key={w.id} className="flex items-center gap-3">
                    <span className="min-w-0 flex-1 truncate text-sm">{w.name}</span>
                    <span className="num text-sm text-danger">{w.accuracy}%</span>
                    <Button size="sm" variant="secondary" onClick={() => start({ mode: 'topic', topic_id: w.id, title: `تقوية: ${w.name}` })}>تمرّن</Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
        <Card title="خطة تطويري المتجددة" actions={<Link className="text-sm underline" to={`/development?employee=${emp}`}>كل الخطط</Link>}>
          {openPlans.length === 0 ? <p className="text-sm text-muted">لا توجد أهداف تلقائية مفتوحة. تُضاف أهداف جديدة تلقائيًا حسب نتائج تمارينك وخطط الطوارئ الجديدة.</p> : (
            <ul className="space-y-3">
              {openPlans.map((p: any) => (
                <li key={p.id}>
                  <div className="flex items-center justify-between gap-2 text-sm"><span>{p.goal}</span><span className={`text-xs ${p.is_late ? 'text-danger' : 'text-muted'}`}>حتى {fmtDate(p.end_date)}</span></div>
                  <Progress value={p.progress} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Drills list
function Drills({ play }: { play: (id: string) => void }) {
  const auth = useAuth();
  const emp = auth.me?.employee?.id;
  const q = useList('drill_scenarios', { filters: { active: true }, pageSize: 100, sort: 'title' });
  const rows = (q.data?.rows ?? []).filter((r: any) => r.steps_count > 0);
  return (
    <div className="space-y-4">
      <Alert tone="info">التشغيل الذهني: تتخيل موقفًا حقيقيًا يتطور خطوة بخطوة، وتختار قرارك في كل خطوة، ثم ترى الشرح. يثبّت تسلسل الإجراءات قبل أن تحتاجها فعلًا.</Alert>
      {q.isLoading ? <Skeleton className="h-32" /> : rows.length === 0 ? <EmptyState icon={<BrainCircuit className="h-8 w-8" />} title="لا توجد سيناريوهات بعد" description="يضيفها المشرف من تبويب المحتوى والأسئلة." /> : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-3">
          {rows.map((r: any) => (
            <Card key={r.id} className="flex flex-col">
              <div className="mb-1 flex flex-wrap gap-1">
                {r.plan_title && <Badge tone="danger"><Siren className="me-1 inline h-3 w-3" />طوارئ</Badge>}
                <Badge tone="info">{label('question_difficulty', r.difficulty)}</Badge>
                <Badge>{r.steps_count} خطوات · {r.est_minutes} د</Badge>
              </div>
              <h3 className="font-semibold">{r.title}</h3>
              <p className="mt-1 line-clamp-3 flex-1 text-sm text-muted">{r.situation}</p>
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-xs text-muted">{r.my_last_run ? `آخر تمرين: ${fmtDate(r.my_last_run)}` : 'لم تتمرن عليه بعد'}</span>
                {emp && <Button size="sm" icon={<Play className="h-4 w-4" />} onClick={() => play(r.id)}>ابدأ</Button>}
              </div>
            </Card>
          ))}
        </div>
      )}
      {(emp || auth.isManager) && (
        <Card title={auth.isManager ? 'سجل التشغيل الذهني' : 'تماريني السابقة'}>
          <DataTable resource="drill_runs" defaultSort="-started_at" baseFilters={auth.isManager ? undefined : { employee_id: emp }} pageSize={10}
            searchPlaceholder="ابحث بالاسم أو السيناريو…"
            columns={[
              { key: 'started_at', header: 'التاريخ', sortKey: 'started_at', render: (r: any) => fmtDateTime(r.started_at) },
              ...(auth.isManager ? [{ key: 'employee_name', header: 'الموظف', sortKey: 'employee_name', mobile: 'title' as const }] : []),
              { key: 'scenario_title', header: 'السيناريو' },
              { key: 'score', header: 'النتيجة', sortKey: 'score', render: (r: any) => (r.finished_at ? <span className="num">{r.score}%</span> : <Badge>لم يكتمل</Badge>) },
              { key: 'critical_misses', header: 'أخطاء حرجة', render: (r: any) => (r.critical_misses ? <Badge tone="danger">{r.critical_misses}</Badge> : '—') },
            ]} />
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Team overview
function TeamOverview() {
  const auth = useAuth();
  const sites = useSites();
  const groups = useOptions('shift_groups', { label: (r) => r.name || r.code, sort: 'code' });
  const [site, setSite] = useState('');
  const [group, setGroup] = useState('');
  const q = useRpc<any[]>('training_overview', { site_id: site || null, group_id: group || null });
  const refresh = useAction((id: string) => api.rpc('refresh_auto_plans', { employee_id: id }), { success: 'تم تحديث خطة التطوير التلقائية' });
  const rows = q.data ?? [];
  const tone = (v: number | null) => (v == null ? '' : v >= 85 ? 'text-success' : v < 70 ? 'text-danger font-semibold' : '');
  return (
    <Card title="متابعة تمرين الفريق">
      <div className="mb-3 grid max-w-xl gap-2 sm:grid-cols-2">
        <Select aria-label="الموقع" value={site} onChange={(e) => setSite(e.target.value)} options={sites.options} placeholder="كل المواقع" />
        <Select aria-label="المجموعة" value={group} onChange={(e) => setGroup(e.target.value)} options={groups.options} placeholder="كل المجموعات" />
      </div>
      {q.isLoading ? <Skeleton className="h-40" /> : rows.length === 0 ? <p className="text-sm text-muted">لا يوجد موظفون.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr>
              <th className="th">الموظف</th><th className="th">المجموعة</th><th className="th">إجابات 30 يومًا</th><th className="th">نسبة الصواب</th>
              <th className="th">مستحقة</th><th className="th">متقنة</th><th className="th">تشغيل ذهني</th><th className="th">خطط لم يطلع عليها</th>
              <th className="th">أضعف موضوع</th><th className="th">آخر نشاط</th><th className="th" />
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.employee_id} className="border-t border-border">
                <td className="td"><Link className="font-medium hover:underline" to={`/employees/${r.employee_id}`}>{r.full_name}</Link><div className="text-xs text-muted">{r.site_name}</div></td>
                <td className="td">{r.group_code || '—'}</td>
                <td className="td num">{r.attempts_30d}</td>
                <td className={`td num ${tone(r.accuracy_30d)}`}>{r.accuracy_30d != null ? `${r.accuracy_30d}%` : '—'}</td>
                <td className="td num">{r.due_now}</td>
                <td className="td num">{r.mastered}</td>
                <td className="td num">{r.drills_30d}{r.drill_avg_30d != null ? ` (${r.drill_avg_30d}%)` : ''}</td>
                <td className="td">{r.pending_acks ? <Badge tone="warning">{r.pending_acks}</Badge> : '—'}</td>
                <td className="td">{r.weakest_topic || '—'}</td>
                <td className="td text-xs">{r.last_activity ? fmtDateTime(r.last_activity) : <span className="text-danger">لم يبدأ</span>}</td>
                <td className="td">{auth.can('training.manage') && <IconButton label="تحديث خطته التلقائية الآن" onClick={() => refresh.mutate(r.employee_id)}><RefreshCw className="h-4 w-4" /></IconButton>}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-muted">خطة التطوير التلقائية تتحدث كل ربع ساعة: موضوع دقته أقل من 70% يضيف هدف تقوية، وخطة طوارئ لم يُطّلع عليها تضيف هدف قراءة، وكل شهر هدف تشغيل ذهني. الأهداف تكتمل تلقائيًا عند التحسن، ورفع مستوى المهارة يبقى بتقييم عملي من المشرف.</p>
    </Card>
  );
}

// ---------------------------------------------------------------- Page
type Tab = 'practice' | 'drills' | 'emergency' | 'exercises' | 'library' | 'content' | 'team';
type ContentTab = 'questions' | 'scenarios' | 'import';

export default function Training() {
  const auth = useAuth();
  const [sp, setSp] = useSearchParams();
  const km = auth.can('knowledge.manage');
  const tab = (sp.get('tab') as Tab) || (auth.me?.employee ? 'practice' : 'emergency');
  const setTab = (t: Tab) => { const n = new URLSearchParams(); n.set('tab', t); setSp(n, { replace: true }); };
  const planId = sp.get('plan');
  const openPlan = (id: string) => { const n = new URLSearchParams(sp); n.set('plan', id); setSp(n); };
  const closePlan = () => { const n = new URLSearchParams(sp); n.delete('plan'); setSp(n, { replace: true }); };
  const [session, setSession] = useState<PracticeMode | null>(null);
  const [drill, setDrill] = useState<string | null>(null);
  const [ct, setCt] = useState<ContentTab>('questions');

  const tabs: { value: Tab; label: string }[] = [
    ...(auth.me?.employee ? [{ value: 'practice' as Tab, label: 'تمريني' }] : []),
    { value: 'drills', label: 'التشغيل الذهني' },
    { value: 'emergency', label: 'خطط الطوارئ' },
    { value: 'exercises', label: 'تمارين الطوارئ' },
    { value: 'library', label: 'الأنظمة والمعدات' },
    ...(km ? [{ value: 'content' as Tab, label: 'المحتوى والأسئلة' }] : []),
    ...(auth.isManager ? [{ value: 'team' as Tab, label: 'متابعة الفريق' }] : []),
  ];

  return (
    <div>
      <PageHeader title="التدريب الذكي والطوارئ" icon={<CalendarCheck className="h-6 w-6" />}
        description="تمرين يومي قصير يتجدد تلقائيًا، تشغيل ذهني للمواقف، وخطط طوارئ موحدة يطّلع عليها الجميع. للتوثيق والتدريب فقط ولا تتحكم المنصة في أي معدة." />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'practice' && <MyPractice start={setSession} openPlan={openPlan} goDrills={() => setTab('drills')} />}
      {tab === 'drills' && <Drills play={setDrill} />}
      {tab === 'emergency' && <EmergencyPlans onOpen={openPlan} />}
      {tab === 'exercises' && <EmergencyExercises />}
      {tab === 'library' && <Library onPractice={auth.me?.employee ? (t) => setSession({ mode: 'topic', topic_id: t.id, title: `تمرين: ${t.name}` }) : undefined} />}
      {tab === 'content' && km && (
        <div>
          <Tabs<ContentTab> value={ct} onChange={setCt} tabs={[{ value: 'questions', label: 'بنك الأسئلة' }, { value: 'scenarios', label: 'سيناريوهات التشغيل الذهني' }, { value: 'import', label: 'استيراد من Excel' }]} />
          {ct === 'questions' && <QuestionBank />}
          {ct === 'scenarios' && <ScenarioManager />}
          {ct === 'import' && <ImportContent />}
        </div>
      )}
      {tab === 'team' && auth.isManager && <TeamOverview />}
      {session && <QuizRunner session={session} onClose={() => setSession(null)} />}
      {drill && <DrillPlayer scenarioId={drill} onClose={() => setDrill(null)} onOpenPlan={(id) => setSp(new URLSearchParams({ tab: 'emergency', plan: id }))} />}
      {planId && <PlanDetail id={planId} onClose={closePlan} />}
    </div>
  );
}
