/** A yearly roster workbook: monthly blocks, each with a header row (Employee, Group, one date per column). */
export type RosterRow = { name: string; group: string; codes: string };
export type Roster = { from: string; to: string; rows: RosterRow[]; problems: string[] };

const DAY = 86400000;
const CODES: Record<string, string> = { M: 'M', D: 'M', N: 'N', O: 'O' };

/** Date cells arrive as YYYY-MM-DD, or as an Excel serial when the cell only shows the day number. */
function toISO(cell: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(cell)) return cell;
  const n = Number(cell);
  return Number.isInteger(n) && n > 40000 && n < 80000 ? new Date((n - 25569) * DAY).toISOString().slice(0, 10) : null;
}

export function parseRoster(sheet: string[][]): Roster {
  const people = new Map<string, { name: string; group: string; days: Map<string, string> }>();
  const problems: string[] = [];
  let dates: (string | null)[] | null = null;
  let min = '', max = '';
  sheet.forEach((raw, i) => {
    const row = raw.map((c) => c.trim());
    if (/^(employee|الموظف)$/i.test(row[0] ?? '')) { dates = row.map((c, j) => (j < 2 ? null : toISO(c))); return; }
    if (!dates || !row[0] || !row[1]) return;
    const p = people.get(row[0]) ?? { name: row[0], group: row[1], days: new Map<string, string>() };
    people.set(row[0], p);
    if (p.group !== row[1]) problems.push(`السطر ${i + 1}: مجموعة ${row[0]} تغيّرت من ${p.group} إلى ${row[1]}، وستُستخدم الأولى`);
    dates.forEach((d, j) => {
      if (!d || !row[j]) return;
      const code = CODES[row[j].toUpperCase()];
      if (!code) { problems.push(`السطر ${i + 1}: رمز غير معروف «${row[j]}» يوم ${d}`); return; }
      p.days.set(d, code);
      if (!min || d < min) min = d;
      if (d > max) max = d;
    });
  });
  if (!min) throw new Error('لم يُعثر على جدول ورديات. يجب أن يبدأ كل شهر بصف عناوين فيه Employee ثم Group ثم تواريخ الأيام.');
  const length = Math.round((Date.parse(max) - Date.parse(min)) / DAY) + 1;
  if (length > 400) throw new Error('الملف يغطي أكثر من سنة واحدة');
  const at = (i: number) => new Date(Date.parse(min) + i * DAY).toISOString().slice(0, 10);
  const rows = [...people.values()].map((p) => ({ name: p.name, group: p.group, codes: Array.from({ length }, (_, i) => p.days.get(at(i)) ?? '.').join('') }));
  for (const r of rows) {
    const missing = r.codes.split('.').length - 1;
    if (missing) problems.push(`${r.name}: ${missing} يوم بلا وردية في الملف`);
  }
  return { from: min, to: max, rows, problems };
}
