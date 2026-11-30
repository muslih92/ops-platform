-- Align the 12h rotation with the real roster: on 2026-11-30 group B starts its
-- day shifts and group D is on nights; the order is D → B → A → C, two days apart.
-- cycle_start_date is the first day-shift day of each group's 8-day cycle (DDNNOOOO),
-- so these absolute dates stay correct whenever this migration is applied.
select set_config('app.reason', 'ضبط بداية دورة المجموعات حسب الجدول الفعلي (B نهاري وD ليلي في 2026-11-30)', true);
update shift_groups g
   set cycle_start_date = v.start_date
  from (values ('D', date '2026-11-28'),
               ('B', date '2026-11-30'),
               ('A', date '2026-12-02'),
               ('C', date '2026-12-04')) as v(code, start_date)
 where g.code = v.code;
