import writeXlsxFile from 'write-excel-file';
import readXlsxFile from 'read-excel-file';

/** Excel template for loading training content in bulk (library, questions, emergency plans, mental-simulation drills). */
export const SHEETS = {
  topics: { name: 'المكتبة', headers: ['النوع', 'الاسم', 'الرمز', 'يتبع (رمز أو اسم)', 'الكمية', 'الوصف', 'أهم النقاط والتحذيرات'] },
  questions: { name: 'الأسئلة', headers: ['الموضوع (رمز أو اسم)', 'النوع', 'السؤال', 'الخيار 1', 'الخيار 2', 'الخيار 3', 'الخيار 4', 'الخيار 5', 'الإجابة الصحيحة', 'الإجابة النموذجية', 'الشرح', 'الصعوبة 1-3'] },
  plans: { name: 'خطط الطوارئ', headers: ['عنوان الخطة', 'النوع', 'متى تُفعّل', 'جهات الاتصال', 'نقطة التجمع', 'معدات السلامة', 'المرحلة', 'الإجراء', 'المسؤول', 'التوقيت', 'خطوة حرجة'] },
  scenarios: { name: 'التشغيل الذهني', headers: ['عنوان السيناريو', 'المشهد الافتتاحي', 'الموضوع', 'خطة الطوارئ', 'تطور الموقف', 'السؤال', 'الخيار 1', 'الخيار 2', 'الخيار 3', 'الخيار 4', 'الإجابة الصحيحة', 'الشرح', 'خطوة حرجة'] },
} as const;

const examples = {
  topics: [
    ['نظام', 'نظام الضخ الرئيسي', 'SYS-01', '', '', 'وصف مختصر للنظام', ''],
    ['معدة', 'مضخة رئيسية', 'EQ-01', 'SYS-01', '4', 'نوعها وقدرتها', 'لا تشغّل المضخة والصمام الطارد مغلق'],
  ],
  questions: [
    ['EQ-01', 'اختيار', 'ما أول ما تتحقق منه قبل تشغيل المضخة؟', 'وضع الصمامات ومستوى السحب', 'لون المضخة', 'ساعات التشغيل فقط', '', '', '1', '', 'التحقق يمنع التشغيل الجاف', '1'],
    ['EQ-01', 'صح وخطأ', 'يجوز تشغيل المضخة والصمام الطارد مغلق لفترة طويلة.', '', '', '', '', '', 'خطأ', '', 'يسبب ارتفاع الحرارة', '2'],
    ['EQ-01', 'مفتوح', 'اشرح خطوات إيقاف المضخة الطبيعي.', '', '', '', '', '', '', 'الإجابة النموذجية هنا', '', '2'],
  ],
  plans: [
    ['مثال: حريق في غرفة الكهرباء', 'حريق', 'دخان أو رائحة احتراق أو إنذار', 'مشرف الوردية، الدفاع المدني', 'نقطة التجمع', 'طفايات ثاني أكسيد الكربون', 'فوري', 'أطلق الإنذار وأبلغ مشرف الوردية', 'أول من يكتشف', 'فورًا', 'نعم'],
    ['', '', '', '', '', '', 'فوري', 'افصل التغذية عن الجزء المتأثر إن كان آمنًا', 'المشغل', 'خلال دقيقة', 'نعم'],
    ['', '', '', '', '', '', 'إبلاغ', 'وثّق الحادثة في تقرير التسليم', 'مشرف الوردية', '', 'لا'],
  ],
  scenarios: [
    ['مثال: دخان في غرفة الكهرباء', 'أثناء الجولة الليلية لاحظت دخانًا خفيفًا يخرج من غرفة الكهرباء.', 'EQ-01', 'مثال: حريق في غرفة الكهرباء', '', 'ما أول إجراء؟', 'أطلق الإنذار وأبلغ المشرف', 'ادخل لتعرف المصدر', 'أكمل الجولة', '', '1', 'الإبلاغ أولًا', 'نعم'],
    ['', '', '', '', 'الدخان يزداد واللوحة ما زالت تعمل.', 'ما الطفاية المناسبة؟', 'ماء', 'ثاني أكسيد الكربون', 'رغوة', '', '2', 'لا توصل الكهرباء', 'لا'],
  ],
};

export async function downloadTemplate() {
  const keys = ['topics', 'questions', 'plans', 'scenarios'] as const;
  const data = keys.map((k) => [
    SHEETS[k].headers.map((h) => ({ value: h, fontWeight: 'bold' as const, backgroundColor: '#E2EEF5' })),
    ...examples[k].map((r) => r.map((v) => ({ value: v, type: String }))),
  ]);
  await writeXlsxFile(data as any, {
    fileName: 'قالب-محتوى-التدريب.xlsx', sheets: keys.map((k) => SHEETS[k].name), rightToLeft: true,
    columns: keys.map((k) => SHEETS[k].headers.map(() => ({ width: 26 }))),
  } as any);
}

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v)).trim();
const yes = (v: unknown) => /^(نعم|y|yes|true|1|✓|x)$/i.test(s(v));
const map = (v: unknown, m: Record<string, string>, def: string) => {
  const x = s(v);
  if (!x) return def;
  for (const [k, val] of Object.entries(m)) if (x.includes(k)) return val;
  return Object.values(m).includes(x) ? x : def;
};
const KB: Record<string, string> = { نظام: 'system', معد: 'equipment', مهم: 'task', سلام: 'safety', أخرى: 'other' };
const QT: Record<string, string> = { صح: 'true_false', مفتوح: 'open', اختيار: 'mcq' };
const EK: Record<string, string> = { حريق: 'fire', توقف: 'emergency_shutdown', كهرباء: 'power_failure', تسرب: 'leak', إصاب: 'injury', أخرى: 'other' };
const PH: Record<string, string> = { فوري: 'immediate', احتواء: 'control', سيطرة: 'control', استعادة: 'recovery', إبلاغ: 'report', توثيق: 'report' };
/** "1" / "1,3" / "١" → 0-based indexes */
const nums = (v: unknown) => s(v).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).split(/[,،\s]+/).filter(Boolean).map((x) => Number(x) - 1).filter((x) => x >= 0);

async function sheet(file: File, name: string): Promise<string[][]> {
  try {
    const rows = await readXlsxFile(file, { sheet: name });
    return rows.slice(1).map((r) => r.map(s)).filter((r) => r.some((c) => c !== ''));
  } catch { return []; }
}

export type ImportData = { topics: any[]; questions: any[]; plans: any[]; scenarios: any[] };

export async function parseTrainingFile(file: File): Promise<ImportData> {
  if (/\.json$/i.test(file.name)) {
    const j = JSON.parse(await file.text());
    return { topics: j.topics || [], questions: j.questions || [], plans: j.plans || [], scenarios: j.scenarios || [] };
  }
  const topics = (await sheet(file, SHEETS.topics.name)).filter((r) => r[1]).map((r) => ({
    kind: map(r[0], KB, 'equipment'), name: r[1], code: r[2], parent: r[3], quantity: r[4] && !isNaN(+r[4]) ? +r[4] : null, description: r[5], key_points: r[6],
  }));
  const questions = (await sheet(file, SHEETS.questions.name)).filter((r) => r[2]).map((r) => {
    const qtype = map(r[1], QT, 'mcq');
    const correct = qtype === 'true_false' ? [/خطأ|خاطئ|false|^2$/i.test(s(r[8])) ? 1 : 0] : nums(r[8]);
    return { topic: r[0], qtype, prompt: r[2], choices: qtype === 'mcq' ? r.slice(3, 8).filter(Boolean) : [], correct, model_answer: r[9], explanation: r[10], difficulty: Number(r[11]) || 2 };
  });
  const plans: any[] = [];
  for (const r of await sheet(file, SHEETS.plans.name)) {
    if (r[0]) plans.push({ title: r[0], kind: map(r[1], EK, 'other'), triggers: r[2], contacts: r[3], assembly_point: r[4], safety_equipment: r[5], steps: [] });
    const p = plans[plans.length - 1];
    if (p && r[7]) p.steps.push({ phase: map(r[6], PH, 'immediate'), action: r[7], role: r[8], time_hint: r[9], critical: yes(r[10]) });
  }
  const scenarios: any[] = [];
  for (const r of await sheet(file, SHEETS.scenarios.name)) {
    if (r[0]) scenarios.push({ title: r[0], situation: r[1] || r[0], topic: r[2], plan: r[3], steps: [] });
    const d = scenarios[scenarios.length - 1];
    if (d && r[5]) d.steps.push({ situation: r[4], prompt: r[5], choices: r.slice(6, 10).filter(Boolean), correct: nums(r[10])[0] ?? 0, explanation: r[11], critical: yes(r[12]) });
  }
  return { topics, questions, plans, scenarios };
}
