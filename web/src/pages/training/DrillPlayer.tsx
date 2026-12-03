import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Play, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { useInvalidate } from '@/lib/hooks';
import { Alert, Badge, Button, cx, Modal, Spinner } from '@/components/ui';

type Step = { step_no: number; situation?: string | null; prompt: string; choices: string[] };
type Run = { run_id: string; title: string; situation: string; est_minutes: number; plan_id?: string | null; steps: Step[] };
type Fb = { correct: boolean; correct_choice: number; explanation?: string | null; critical: boolean; finished: boolean; correct_steps: number; total_steps: number; critical_misses: number };

/** Mental simulation: the situation unfolds step by step; the operator decides at each step and gets immediate feedback. */
export function DrillPlayer({ scenarioId, onClose, onOpenPlan }: { scenarioId: string; onClose: () => void; onOpenPlan?: (id: string) => void }) {
  const invalidate = useInvalidate();
  const [run, setRun] = useState<Run | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [i, setI] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const [fb, setFb] = useState<Fb | null>(null);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState<Fb | null>(null);

  useEffect(() => { api.rpc<Run>('drill_start', { scenario_id: scenarioId }).then(setRun).catch((e) => setErr(e.message)); }, [scenarioId]);
  const close = () => { invalidate(); onClose(); };
  const step = run?.steps[i];

  const answer = async () => {
    if (!run || !step || pick === null) return;
    setBusy(true);
    try {
      const r = await api.rpc<Fb>('drill_answer', { run_id: run.run_id, step_no: step.step_no, choice: pick });
      setFb(r);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const next = () => {
    if (fb?.finished) { setFinished(fb); return; }
    setI(i + 1); setPick(null); setFb(null);
  };

  let footer = null;
  if (run && !started) footer = <Button icon={<Play className="h-4 w-4" />} onClick={() => setStarted(true)}>ابدأ</Button>;
  else if (finished) footer = <Button onClick={close}>إغلاق</Button>;
  else if (fb) footer = <Button onClick={next}>{fb.finished ? 'عرض النتيجة' : 'تطور الموقف ←'}</Button>;
  else if (step) footer = <Button loading={busy} disabled={pick === null} onClick={answer}>نفّذ القرار</Button>;

  const pct = finished ? Math.round((100 * finished.correct_steps) / Math.max(1, finished.total_steps)) : 0;
  return (
    <Modal open onClose={close} title={run ? `تشغيل ذهني: ${run.title}` : 'تشغيل ذهني'} size="lg" footer={footer}>
      {err && <Alert tone="danger" className="mb-3">{err}</Alert>}
      {!run && !err && <Spinner />}
      {run && !started && (
        <div>
          <Alert tone="info" className="mb-3">تخيّل أنك في موقعك الآن. اقرأ الموقف وفكّر في الإجراء كما ستنفذه فعلًا، ثم اختر. المدة التقديرية {run.est_minutes} دقائق.</Alert>
          <div className="rounded-lg border border-border bg-surface-2 p-4">
            <div className="mb-1 text-sm font-semibold text-muted">الموقف</div>
            <p className="whitespace-pre-line text-base leading-relaxed">{run.situation}</p>
          </div>
        </div>
      )}
      {run && started && !finished && step && (
        <div>
          <div className="mb-3 flex gap-1" aria-label="التقدم">
            {run.steps.map((s, k) => <span key={s.step_no} className={cx('h-1.5 flex-1 rounded-full', k < i ? 'bg-accent' : k === i ? 'bg-accent/60' : 'bg-border')} />)}
          </div>
          {i === 0 && <p className="mb-3 whitespace-pre-line rounded-lg bg-surface-2 p-3 text-sm">{run.situation}</p>}
          {step.situation && <p className="mb-3 whitespace-pre-line rounded-lg border-s-4 border-warning bg-warning-soft p-3 text-sm">{step.situation}</p>}
          <p className="mb-3 font-semibold">{step.prompt}</p>
          <div className="space-y-2">
            {step.choices.map((c, k) => {
              const right = fb && fb.correct_choice === k;
              const wrong = fb && pick === k && !fb.correct;
              return (
                <button key={k} type="button" disabled={!!fb} onClick={() => setPick(k)}
                  className={cx('flex w-full items-center gap-2 rounded-lg border p-3 text-start',
                    right ? 'border-success bg-success-soft' : wrong ? 'border-danger bg-danger-soft' : pick === k ? 'border-accent bg-accent/10' : 'border-border hover:bg-surface-2')}>
                  <span className="flex-1">{c}</span>
                  {right && <CheckCircle2 className="h-5 w-5 text-success" aria-hidden />}
                  {wrong && <XCircle className="h-5 w-5 text-danger" aria-hidden />}
                </button>
              );
            })}
          </div>
          {fb && (
            <div className={cx('mt-3 rounded-lg p-3 text-sm', fb.correct ? 'bg-success-soft' : 'bg-danger-soft')}>
              <div className="flex items-center gap-2 font-semibold">
                {fb.correct ? 'قرار صحيح' : 'قرار غير صحيح'}
                {fb.critical && !fb.correct && <Badge tone="danger"><AlertTriangle className="me-1 inline h-3 w-3" />خطوة حرجة</Badge>}
              </div>
              {fb.explanation && <p className="mt-1 whitespace-pre-line">{fb.explanation}</p>}
            </div>
          )}
        </div>
      )}
      {finished && (
        <div className="py-3 text-center">
          <div className="num text-4xl font-bold">{pct}%</div>
          <p className="mt-1 text-muted">{finished.correct_steps} قرارات صحيحة من {finished.total_steps}</p>
          {finished.critical_misses > 0
            ? <Alert tone="danger" className="mt-3 text-start">أخطأت في {finished.critical_misses} خطوة حرجة. راجع خطة الطوارئ المرتبطة وأعد التمرين.</Alert>
            : <Alert tone="success" className="mt-3 text-start">لم تخطئ في أي خطوة حرجة.</Alert>}
          {run?.plan_id && onOpenPlan && <Button className="mt-3" variant="secondary" onClick={() => { const id = run.plan_id!; close(); onOpenPlan(id); }}>فتح خطة الطوارئ المرتبطة</Button>}
        </div>
      )}
    </Modal>
  );
}
