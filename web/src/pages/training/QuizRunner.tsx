import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { useInvalidate } from '@/lib/hooks';
import { label } from '@/lib/i18n';
import { Alert, Badge, Button, cx, EmptyState, Modal, Spinner, Textarea } from '@/components/ui';

type Q = { id: string; qtype: 'mcq' | 'true_false' | 'open'; prompt: string; choices: string[]; multi: boolean; difficulty: number; topic_name?: string; skill_name?: string; box?: number | null };
type Feedback = { result?: 'correct' | 'partial' | 'wrong'; correct?: number[]; explanation?: string | null; model_answer?: string | null; reveal?: boolean; due_on?: string };

export type PracticeMode = { mode: 'daily' | 'topic' | 'review'; topic_id?: string; title: string; count?: number };

/** One practice session: a short set of questions, graded one by one with explanation. */
export function QuizRunner({ session, onClose }: { session: PracticeMode; onClose: () => void }) {
  const invalidate = useInvalidate();
  const [qs, setQs] = useState<Q[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const [chosen, setChosen] = useState<number[]>([]);
  const [open, setOpen] = useState('');
  const [fb, setFb] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState(false);
  const [score, setScore] = useState({ correct: 0, partial: 0, wrong: 0 });

  useEffect(() => {
    api.rpc<Q[]>('practice_set', { mode: session.mode, topic_id: session.topic_id, count: session.count ?? (session.mode === 'daily' ? 5 : 10) })
      .then((r) => setQs(r || [])).catch((e) => setErr(e.message));
  }, [session]);

  const q = qs?.[i];
  const done = qs && i >= qs.length;
  const close = () => { invalidate(); onClose(); };

  const submit = async (self?: 'correct' | 'partial' | 'wrong') => {
    if (!q) return;
    setBusy(true);
    try {
      const r = await api.rpc<Feedback>('quiz_answer', {
        question_id: q.id, chosen: q.qtype === 'open' ? null : chosen, open_answer: q.qtype === 'open' ? open : null,
        self_grade: self ?? null, source: session.mode,
      });
      setFb(r);
      if (r.result) setScore((s) => ({ ...s, [r.result!]: s[r.result!] + 1 }));
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const next = () => { setI(i + 1); setChosen([]); setOpen(''); setFb(null); setErr(null); };
  const toggle = (k: number) => {
    if (fb?.result) return;
    if (q?.multi) setChosen((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]));
    else setChosen([k]);
  };
  const graded = !!fb?.result;

  let footer = null;
  if (q && !done) {
    if (graded) footer = <Button onClick={next}>{i + 1 < qs!.length ? 'السؤال التالي' : 'عرض النتيجة'}</Button>;
    else if (q.qtype === 'open' && fb?.reveal) footer = (
      <div className="flex flex-wrap gap-2">
        <span className="self-center text-sm text-muted">قيّم إجابتك بصدق:</span>
        <Button variant="secondary" loading={busy} onClick={() => submit('wrong')}>لم أعرفها</Button>
        <Button variant="secondary" loading={busy} onClick={() => submit('partial')}>عرفت جزءًا</Button>
        <Button loading={busy} onClick={() => submit('correct')}>عرفتها كاملة</Button>
      </div>
    );
    else if (q.qtype === 'open') footer = <Button loading={busy} onClick={() => submit()}>اعرض الإجابة النموذجية</Button>;
    else footer = <Button loading={busy} disabled={!chosen.length} onClick={() => submit()}>تحقق من الإجابة</Button>;
  } else if (done) footer = <Button onClick={close}>إغلاق</Button>;

  return (
    <Modal open onClose={close} title={session.title} size="lg" footer={footer}>
      {err && <Alert tone="danger" className="mb-3">{err}</Alert>}
      {!qs && !err && <Spinner />}
      {qs && qs.length === 0 && (
        <EmptyState title="لا توجد أسئلة الآن" description={session.mode === 'review' ? 'لا توجد أسئلة أخطأت فيها مؤخرًا. أحسنت.' : 'أنهيت أسئلتك المستحقة، أو لم تُضف أسئلة بعد لهذا الموضوع.'} />
      )}
      {q && !done && (
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="num">السؤال {i + 1} من {qs!.length}</span>
            {q.topic_name && <Badge>{q.topic_name}</Badge>}
            <Badge tone="info">{label('question_difficulty', q.difficulty)}</Badge>
            {q.box ? <Badge tone="neutral">مستوى الحفظ {q.box}/5</Badge> : <Badge tone="success">جديد</Badge>}
          </div>
          <p className="mb-4 whitespace-pre-line text-base font-semibold leading-relaxed">{q.prompt}</p>
          {q.multi && !graded && <p className="mb-2 text-xs text-muted">اختر كل الإجابات الصحيحة.</p>}
          {q.qtype !== 'open' ? (
            <div className="space-y-2">
              {q.choices.map((c, k) => {
                const isRight = graded && fb!.correct!.includes(k);
                const isWrongPick = graded && chosen.includes(k) && !isRight;
                return (
                  <button key={k} type="button" onClick={() => toggle(k)} disabled={graded}
                    className={cx('flex w-full items-center gap-2 rounded-lg border p-3 text-start transition-colors',
                      isRight ? 'border-success bg-success-soft' : isWrongPick ? 'border-danger bg-danger-soft'
                        : chosen.includes(k) ? 'border-accent bg-accent/10' : 'border-border hover:bg-surface-2')}>
                    <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border text-xs">{k + 1}</span>
                    <span className="flex-1">{c}</span>
                    {isRight && <CheckCircle2 className="h-5 w-5 text-success" aria-label="الإجابة الصحيحة" />}
                    {isWrongPick && <XCircle className="h-5 w-5 text-danger" aria-label="إجابة خاطئة" />}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              <Textarea value={open} onChange={(e) => setOpen(e.target.value)} rows={4} disabled={!!fb} placeholder="اكتب إجابتك أو فكّر فيها ثم اعرض الإجابة النموذجية" aria-label="إجابتك" />
              {fb?.model_answer && (
                <div className="rounded-lg border border-info/40 bg-info-soft p-3">
                  <div className="mb-1 text-sm font-semibold">الإجابة النموذجية</div>
                  <p className="whitespace-pre-line text-sm">{fb.model_answer}</p>
                </div>
              )}
            </div>
          )}
          {graded && (
            <div className={cx('mt-4 rounded-lg p-3 text-sm', fb!.result === 'correct' ? 'bg-success-soft' : fb!.result === 'partial' ? 'bg-warning-soft' : 'bg-danger-soft')}>
              <div className="font-semibold">{fb!.result === 'correct' ? 'إجابة صحيحة' : fb!.result === 'partial' ? 'إجابة جزئية' : 'إجابة غير صحيحة'}</div>
              {fb!.explanation && <p className="mt-1 whitespace-pre-line">{fb!.explanation}</p>}
              <p className="mt-1 text-xs text-muted">
                {fb!.result === 'correct' ? 'سيعود لك هذا السؤال بعد فترة أطول للتثبيت.' : 'سيعود لك هذا السؤال قريبًا للمراجعة.'}
              </p>
            </div>
          )}
        </div>
      )}
      {done && qs!.length > 0 && (
        <div className="py-4 text-center">
          <div className="num text-4xl font-bold">{score.correct}/{qs!.length}</div>
          <p className="mt-2 text-muted">إجابات صحيحة{score.partial ? ` و${score.partial} جزئية` : ''}.</p>
          <p className="mt-3 text-sm">الأسئلة التي أخطأت فيها ستعود لك غدًا، والصحيحة تتباعد تدريجيًا حتى تثبت.</p>
        </div>
      )}
    </Modal>
  );
}
