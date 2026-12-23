// Yearly shift roster import. The client reads the workbook and sends one string of day codes per
// employee, starting at `from`: M (morning), N (night), O (off), '.' (no value for that day).
// Nothing is stored per day: the schedule comes from each group's cycle, so the import places the
// employees in groups and reports every day where the file and the system's calendar disagree.
import { HttpError } from './errors.js';

const DAY = 86400000;
const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const addDays = (iso, n) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);
const letterOf = { M: 'D', N: 'N', O: 'O' };
const mod = (a, n) => ((a % n) + n) % n;

export function expectedLetter(pattern, start, iso) {
  return pattern[mod((Date.parse(iso) - Date.parse(start)) / DAY, pattern.length)];
}

export function deviations(codes, from, pattern, start) {
  const out = [];
  for (let i = 0; i < codes.length; i++) {
    if (codes[i] === '.') continue;
    const day = addDays(from, i);
    const expected = expectedLetter(pattern, start, day);
    if (letterOf[codes[i]] !== expected) out.push({ day, file: letterOf[codes[i]], system: expected });
  }
  return out;
}

/** The group named in the file, or for labels such as "Fixed 12h" / "General" the own-pattern group that fits the days best. */
export function resolveGroup(label, codes, from, groups) {
  const named = groups.find((g) => norm(g.code) === norm(label) || norm(g.name) === norm(label));
  if (named) return named;
  const days = [...codes].filter((c) => c !== '.').length;
  const best = groups.filter((g) => g.own_pattern)
    .map((g) => ({ g, n: deviations(codes, from, g.pattern, g.cycle_start_date).length }))
    .sort((a, b) => a.n - b.n)[0];
  return best && days && best.n <= days * 0.1 ? best.g : null;
}

/** First cycle start inside the file that would make every day match, if there is one. */
export function cycleStartFor(codes, from, pattern) {
  for (let i = 0; i < pattern.length; i++) {
    const start = addDays(from, i);
    if (deviations(codes, from, pattern, start).length === 0) return start;
  }
  return null;
}

function validate(body) {
  const { from, rows } = body || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || Number.isNaN(Date.parse(from))) throw new HttpError(400, 'تاريخ بداية الجدول غير صحيح');
  if (!Array.isArray(rows) || !rows.length || rows.length > 1000) throw new HttpError(400, 'عدد الموظفين يجب أن يكون بين 1 و1000');
  const seen = new Set();
  for (const r of rows) {
    if (norm(r?.name).length < 2) throw new HttpError(400, 'يوجد صف بلا اسم موظف');
    if (typeof r.codes !== 'string' || !/^[MNO.]{1,400}$/.test(r.codes)) throw new HttpError(400, `رموز الورديات غير صحيحة للموظف ${r.name}`);
    if (seen.has(norm(r.name))) throw new HttpError(400, `الاسم مكرر في الملف: ${r.name}`);
    seen.add(norm(r.name));
  }
  return { from, rows };
}

async function analyse(c, { from, rows }) {
  const groups = (await c.query(
    `select id, code, name, cycle_start_date, pattern is not null own_pattern, coalesce(pattern, app.rotation_pattern()) pattern
     from shift_groups where archived_at is null order by code`)).rows;
  const emps = (await c.query('select id, full_name, employee_number, group_id from employees where archived_at is null')).rows;
  return rows.map((r) => {
    const g = resolveGroup(r.group, r.codes, from, groups);
    const dev = g ? deviations(r.codes, from, g.pattern, g.cycle_start_date) : [];
    const same = emps.filter((e) => norm(e.full_name) === norm(r.name));
    return {
      name: String(r.name).trim(), group_label: String(r.group ?? ''),
      group: g && { id: g.id, code: g.code, name: g.name },
      days: [...r.codes].filter((x) => x !== '.').length,
      deviation_count: dev.length, deviations: dev.slice(0, 10),
      suggested_start: g && dev.length ? cycleStartFor(r.codes, from, g.pattern) : null,
      match: same.length === 1 ? { id: same[0].id, full_name: same[0].full_name, employee_number: same[0].employee_number } : null,
      ambiguous: same.length > 1,
    };
  });
}

export async function previewRoster(c, body) {
  return { rows: await analyse(c, validate(body)) };
}

async function placeInGroup(c, empId, group, effective, reason) {
  const e = (await c.query('select group_id, app.employee_group(id, $2) at_date, id = app.my_employee_id() is_me from employees where id = $1', [empId, effective])).rows[0];
  if (e.at_date === group.id) return 'unchanged';
  if (!e.at_date) {
    const u = await c.query('update employees set group_id = $2 where id = $1', [empId, group.id]);
    if (!u.rowCount) throw new HttpError(403, 'ليست لديك صلاحية على هذا الموظف');
    return 'placed';
  }
  // Already in another group: keep the history with a dated transfer instead of overwriting it.
  const pending = await c.query(`select 1 from group_transfers where employee_id = $1 and to_group_id = $2 and status = 'pending' and archived_at is null`, [empId, group.id]);
  if (pending.rowCount) return 'pending';
  const t = (await c.query(
    `insert into group_transfers(employee_id, to_group_id, kind, start_date, reason) values ($1, $2, 'permanent', $3, $4) returning id`,
    [empId, group.id, effective, reason])).rows[0];
  const can = (await c.query(`select app.has_perm('rotation.approve') and app.can_manage_employee($1) ok`, [empId])).rows[0].ok;
  if (!can || e.is_me) return 'pending';
  await c.query(`select app.rotation_decide('transfer', $1, 'approved', $2)`, [t.id, reason]);
  return 'transferred';
}

/** All or nothing: any error rolls the whole import back. */
export async function applyRoster(c, body) {
  const input = validate(body);
  const info = await analyse(c, input);
  const effective = (await c.query('select greatest(current_date, $1::date) d', [input.from])).rows[0].d;
  const reason = `استيراد جدول الورديات من ${input.from}`;
  const out = { created: 0, placed: 0, transferred: 0, pending: 0, unchanged: 0, skipped: 0 };
  const used = new Set();
  for (let i = 0; i < info.length; i++) {
    const r = input.rows[i], a = info[i];
    if (r.action === 'skip') { out.skipped++; continue; }
    try {
      if (!a.group) throw new HttpError(400, 'لم تُعرف مجموعته');
      if (r.action === 'create') {
        const number = String(r.employee_number ?? '').trim();
        const name = String(r.full_name || r.name).trim();
        if (!number) throw new HttpError(400, 'الرقم الوظيفي مطلوب');
        await c.query('insert into employees(employee_number, full_name, primary_site_id, group_id) values ($1, $2, $3, $4)',
          [number, name, body.site_id || null, a.group.id]);
        out.created++;
      } else if (r.action === 'link' && r.employee_id) {
        if (used.has(r.employee_id)) throw new HttpError(400, 'اختير نفس الموظف لأكثر من صف');
        used.add(r.employee_id);
        if (!(await c.query('select 1 from employees where id = $1 and archived_at is null', [r.employee_id])).rowCount) throw new HttpError(404, 'الموظف غير موجود');
        out[await placeInGroup(c, r.employee_id, a.group, effective, reason)]++;
      } else throw new HttpError(400, 'حدد الإجراء');
    } catch (e) {
      if (e.code === '23505') throw new HttpError(409, `${a.name}: الرقم الوظيفي ${r.employee_number} مستخدم لموظف آخر، ولم يُحفظ شيء`);
      if (e.code === '42501') throw new HttpError(403, `${a.name}: ليست لديك صلاحية على هذا الموظف أو الموقع، ولم يُحفظ شيء`);
      if (e instanceof HttpError) throw new HttpError(e.status, `${a.name}: ${e.message}، ولم يُحفظ شيء`);
      throw e;
    }
  }
  return out;
}
