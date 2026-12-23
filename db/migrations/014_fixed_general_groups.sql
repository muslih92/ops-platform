-- =====================================================================
-- الدوام الثابت والدوام العام بجانب المجموعات الدوارة A/B/C/D
-- لكل مجموعة نمط اختياري خاص بها؛ إذا كان فارغًا تتبع دورة النظام (DDNNOOOO).
-- =====================================================================
alter table shift_groups add column pattern text check (pattern is null or pattern ~ '^[DNO]{1,31}$');
comment on column shift_groups.pattern is 'Own repeating pattern starting at cycle_start_date; null = the rotation pattern in system_settings';

-- 7-day patterns: fixed 12h staff are off on Friday, general duty is off on Friday and Saturday.
insert into shift_groups(code, name, color, cycle_start_date, pattern, notes) values
  ('FD', 'دوام ثابت نهاري', '#ca8a04', date '2026-01-03', 'DDDDDDO', '12 ساعة نهاري، راحة الجمعة'),
  ('FN', 'دوام ثابت ليلي', '#4338ca', date '2026-01-03', 'NNNNNNO', '12 ساعة ليلي، راحة الجمعة'),
  ('GN', 'الدوام العام', '#475569', date '2026-01-04', 'DDDDDOO', 'نهاري من الأحد إلى الخميس، راحة الجمعة والسبت')
on conflict (code) do nothing;

create or replace function app.group_base(p_group uuid, p_date date) returns text
language sql stable security definer set search_path = public, app as $$
  select substr(x.pat, (((p_date - x.start) % length(x.pat)) + length(x.pat)) % length(x.pat) + 1, 1)
  from (select coalesce(g.pattern, app.rotation_pattern()) pat, g.cycle_start_date start from shift_groups g where g.id = p_group) x
$$;

-- pattern sits inside g.*, so the view has to be rebuilt
drop view v_shift_groups;
create view v_shift_groups with (security_invoker = true) as
  select g.*,
    (select count(*) from employees e where e.group_id = g.id and e.archived_at is null and e.status in ('active','on_leave'))::int as members_count,
    app.group_shift(g.id, current_date) as today
  from shift_groups g;
grant select on v_shift_groups to app_user;

-- the short-handed group defaults to the rotating group on that shift, not to fixed or general staff
create or replace function app.coverage_before() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if tg_op = 'INSERT' then
    if new.method = 'day_compensation' then new.comp_days := coalesce(new.comp_days, 1); else new.comp_days := null; new.comp_date := null; end if;
    if new.group_id is null then
      new.group_id := (select id from shift_groups where archived_at is null and app.group_shift(id, new.work_date) = new.shift_kind
                       order by (pattern is null) desc, code limit 1);
    end if;
    if new.site_id is null and new.absent_employee_id is not null then new.site_id := app.employee_site(new.absent_employee_id); end if;
  end if;
  return new;
end $$;

-- dashboard: the headline group and the next-days strip show the rotating groups only
create or replace function app.rotation_dashboard(p_site uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public, app as $$
declare yr int := extract(year from current_date)::int; m0 date := date_trunc('month', current_date)::date;
begin
  if app.uid() is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  return jsonb_build_object(
    'today', (select coalesce(jsonb_agg(x order by x->>'kind'), '[]') from (
        select jsonb_build_object('kind', r.shift_kind,
          'group', coalesce(min(r.group_code) filter (where g.pattern is null and r.state <> 'covering'), min(r.group_code)),
          'total', count(*) filter (where r.state <> 'covering'),
          'present', count(*) filter (where r.state not in ('absent','covering')),
          'absent', count(*) filter (where r.state = 'absent'),
          'covering', count(*) filter (where r.state = 'covering')) x
        from app.duty_roster(current_date) r left join shift_groups g on g.code = r.group_code
        where p_site is null or r.employee_id in (select id from employees where primary_site_id = p_site)
        group by r.shift_kind) q),
    'next_days', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'D', d, 'N', n) order by day), '[]') from (
        select day, max(group_code) filter (where actual = 'D') d, max(group_code) filter (where actual = 'N') n
        from app.rotation_calendar(current_date, current_date + 6) rc
        join shift_groups g on g.id = rc.group_id and g.pattern is null group by day) c),
    'pending', jsonb_build_object(
        'swaps', (select count(*) from shift_swaps where status = 'pending' and archived_at is null),
        'coverage', (select count(*) from coverage_requests r where status = 'pending' and archived_at is null
                       and app.can_see_employee(r.covering_employee_id) and (p_site is null or r.site_id = p_site)),
        'transfers', (select count(*) from group_transfers t where status = 'pending' and archived_at is null
                       and app.can_see_employee(t.employee_id) and (p_site is null or app.employee_site(t.employee_id) = p_site)),
        'overtime', (select count(*) from overtime_entries o where status = 'pending' and archived_at is null
                       and app.can_see_employee(o.employee_id) and (p_site is null or o.site_id = p_site))),
    'overtime_month', (select coalesce(jsonb_agg(x order by (x->>'hours')::numeric desc), '[]') from (
        select jsonb_build_object('cause', cause, 'hours', sum(hours), 'count', count(*)) x
        from overtime_entries o where status = 'approved' and archived_at is null and work_date >= m0
          and app.can_see_employee(o.employee_id) and (p_site is null or o.site_id = p_site)
        group by cause) q),
    'overtime_top', (select coalesce(jsonb_agg(x), '[]') from (
        select jsonb_build_object('name', e.full_name, 'hours', sum(o.hours)) x
        from overtime_entries o join employees e on e.id = o.employee_id
        where o.status = 'approved' and o.archived_at is null and o.work_date >= m0
          and app.can_see_employee(o.employee_id) and (p_site is null or o.site_id = p_site)
        group by e.full_name order by sum(o.hours) desc limit 5) q),
    'leave', (select jsonb_build_object(
        'employees', count(*),
        'above_cap', count(*) filter (where above_cap > 0),
        'above_cap_days', coalesce(sum(above_cap), 0),
        'entered', count(*) filter (where has_record),
        'top', (select coalesce(jsonb_agg(jsonb_build_object('name', full_name, 'remaining', remaining, 'above', above_cap)), '[]') from (
                  select * from app.leave_balance_report(yr, p_site) where above_cap > 0 order by above_cap desc limit 5) t))
      from app.leave_balance_report(yr, p_site)),
    'year_end_alert', extract(month from current_date) >= 10
  );
end $$;
grant execute on function app.rotation_dashboard(uuid) to app_user;
