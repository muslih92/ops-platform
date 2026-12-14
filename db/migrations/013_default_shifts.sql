-- Default general shifts (day / night) so pickers such as the shift handover report
-- always have options on a fresh database. Times follow the rotation settings
-- (12h shifts, day 06:00–18:00, night 18:00–06:00). Only inserted when no active
-- shift exists yet; admins can rename, edit or archive them in «المناوبات».
do $$
declare
  rot jsonb := coalesce((select value from system_settings where key = 'rotation'), '{}'::jsonb);
  d time := coalesce(rot->>'day_start', '06:00')::time;
  n time := coalesce(rot->>'night_start', '18:00')::time;
begin
  if not exists (select 1 from shifts where archived_at is null) then
    insert into shifts(name, code, site_id, start_time, end_time) values
      ('الوردية النهارية', 'D', null, d, n),
      ('الوردية الليلية', 'N', null, n, d);
  end if;
end $$;
