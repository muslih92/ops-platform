-- =====================================================================
-- التدريب الذكي وخطط الطوارئ:
--   مكتبة المعرفة (الأنظمة والمعدات والمهام)، بنك الأسئلة مع التكرار المتباعد،
--   التشغيل الذهني (سيناريوهات خطوة بخطوة)، خطط الطوارئ وإجراءاتها،
--   الاطلاع والإقرار، تمارين الطوارئ لكل مجموعة، وخطة تطوير متجددة تلقائيًا.
-- المنصة للتوثيق والتدريب فقط ولا تتحكم في أي معدة.
-- يضيف جداول وأعمدة جديدة فقط؛ البيانات الحالية تبقى كما هي.
-- =====================================================================

create type kb_kind as enum ('system','equipment','task','safety','other');
create type question_type as enum ('mcq','true_false','open');
create type emergency_kind as enum ('fire','emergency_shutdown','power_failure','leak','injury','other');
create type emergency_phase as enum ('immediate','control','recovery','report');
create type exercise_kind as enum ('tabletop','field','mental');
create type exercise_status as enum ('planned','done','cancelled');
create type exercise_result as enum ('excellent','good','needs_improvement','fail');

insert into permissions(key, name, category) values
  ('knowledge.manage', 'إدارة بنك الأسئلة والتشغيل الذهني وخطط الطوارئ', 'التمكين')
on conflict (key) do nothing;
insert into role_permissions(role_id, permission_id)
select r.id, p.id from roles r join permissions p on p.key = 'knowledge.manage'
where r.key in ('system_admin','operations_manager','site_supervisor')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Knowledge library: systems, equipment, tasks, safety topics
-- ---------------------------------------------------------------------
create table kb_topics (
  id uuid primary key default gen_random_uuid(),
  kind kb_kind not null default 'equipment',
  name text not null check (length(trim(name)) between 2 and 200),
  code text,
  parent_id uuid references kb_topics(id),
  site_id uuid references sites(id),
  quantity int check (quantity is null or quantity >= 0),
  description text,
  key_points text,                       -- أهم النقاط والتحذيرات للمشغل
  skill_ids uuid[] not null default '{}',
  sort_order int not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  created_by uuid, updated_by uuid, archived_at timestamptz, archived_by uuid,
  check (parent_id is null or parent_id <> id)
);
create index kb_topics_parent_idx on kb_topics(parent_id);

-- ---------------------------------------------------------------------
-- Emergency plans and their steps
-- ---------------------------------------------------------------------
create table emergency_plans (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 3 and 200),
  kind emergency_kind not null default 'other',
  site_id uuid references sites(id),          -- null = all sites
  topic_id uuid references kb_topics(id),
  purpose text,                               -- الهدف والنطاق
  triggers text,                              -- متى تُفعّل / علامات الحالة
  contacts text,                              -- جهات الاتصال والإبلاغ
  assembly_point text,                        -- نقطة التجمع
  safety_equipment text,                      -- معدات السلامة المطلوبة
  version int not null default 1 check (version >= 1),
  published_at timestamptz,
  review_every_months int not null default 12 check (review_every_months between 1 and 60),
  last_reviewed_at date,
  active boolean not null default true,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  created_by uuid, updated_by uuid, archived_at timestamptz, archived_by uuid
);

create table emergency_steps (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references emergency_plans(id),
  step_no int not null check (step_no between 1 and 200),
  phase emergency_phase not null default 'immediate',
  action text not null check (length(trim(action)) between 3 and 2000),
  role text,                                  -- المسؤول عن الخطوة
  time_hint text,                             -- مثال: خلال دقيقة
  critical boolean not null default false,
  notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  created_by uuid, updated_by uuid, archived_at timestamptz, archived_by uuid
);
create index emergency_steps_plan_idx on emergency_steps(plan_id, step_no);

create table plan_acknowledgements (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references emergency_plans(id),
  employee_id uuid not null references employees(id),
  version int not null,
  acknowledged_at timestamptz not null default now(),
  unique (plan_id, employee_id, version)
);
create index plan_ack_emp_idx on plan_acknowledgements(employee_id);

create table emergency_exercises (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid references emergency_plans(id),
  group_id uuid references shift_groups(id),
  site_id uuid references sites(id),
  kind exercise_kind not null default 'tabletop',
  planned_date date not null,
  done_date date,
  status exercise_status not null default 'planned',
  participant_ids uuid[] not null default '{}',
  duration_minutes int check (duration_minutes is null or duration_minutes between 1 and 1440),
  response_minutes numeric(6,1) check (response_minutes is null or response_minutes >= 0),
  result exercise_result,
  observations text,
  corrective_actions text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  created_by uuid, updated_by uuid, archived_at timestamptz, archived_by uuid,
  check (status <> 'done' or done_date is not null)
);
create index emergency_exercises_date_idx on emergency_exercises(planned_date);

-- ---------------------------------------------------------------------
-- Question bank + spaced repetition
-- ---------------------------------------------------------------------
create table quiz_questions (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid references kb_topics(id),
  skill_id uuid references skills(id),
  emergency_plan_id uuid references emergency_plans(id),
  qtype question_type not null default 'mcq',
  prompt text not null check (length(trim(prompt)) between 5 and 2000),
  choices jsonb not null default '[]',
  correct int[] not null default '{}',        -- 0-based indexes into choices
  model_answer text,
  explanation text,
  difficulty int not null default 2 check (difficulty between 1 and 3),
  active boolean not null default true,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  created_by uuid, updated_by uuid, archived_at timestamptz, archived_by uuid
);
create index quiz_questions_topic_idx on quiz_questions(topic_id);
create index quiz_questions_skill_idx on quiz_questions(skill_id);

-- Leitner box per employee and question: 1 (new/wrong) … 5 (mastered)
create table review_cards (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id),
  question_id uuid not null references quiz_questions(id),
  box int not null default 1 check (box between 1 and 5),
  due_on date not null default current_date,
  correct_count int not null default 0,
  wrong_count int not null default 0,
  last_result text check (last_result in ('correct','partial','wrong')),
  last_answered_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  created_by uuid, updated_by uuid,
  unique (employee_id, question_id)
);
create index review_cards_due_idx on review_cards(employee_id, due_on);

create table quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id),
  question_id uuid not null references quiz_questions(id),
  source text not null default 'daily' check (source in ('daily','topic','review')),
  chosen int[],
  open_answer text,
  result text not null check (result in ('correct','partial','wrong')),
  answered_at timestamptz not null default now()
);
create index quiz_attempts_emp_idx on quiz_attempts(employee_id, answered_at desc);
create index quiz_attempts_q_idx on quiz_attempts(question_id);

-- ---------------------------------------------------------------------
-- Mental simulation (التشغيل الذهني): a scenario that unfolds step by step
-- ---------------------------------------------------------------------
create table drill_scenarios (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 3 and 200),
  situation text not null check (length(trim(situation)) >= 5),   -- المشهد الافتتاحي
  topic_id uuid references kb_topics(id),
  emergency_plan_id uuid references emergency_plans(id),
  skill_id uuid references skills(id),
  difficulty int not null default 2 check (difficulty between 1 and 3),
  est_minutes int not null default 5 check (est_minutes between 1 and 120),
  active boolean not null default true,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  created_by uuid, updated_by uuid, archived_at timestamptz, archived_by uuid
);

create table drill_steps (
  id uuid primary key default gen_random_uuid(),
  scenario_id uuid not null references drill_scenarios(id),
  step_no int not null check (step_no between 1 and 50),
  situation text,                     -- تطور الموقف قبل هذا السؤال
  prompt text not null check (length(trim(prompt)) >= 3),
  choices jsonb not null default '[]',
  correct int not null default 0,
  explanation text,
  critical boolean not null default false,   -- خطأ فيها = خطأ جسيم
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  created_by uuid, updated_by uuid, archived_at timestamptz, archived_by uuid
);
create index drill_steps_scn_idx on drill_steps(scenario_id, step_no);

create table drill_runs (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id),
  scenario_id uuid not null references drill_scenarios(id),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  total_steps int not null default 0,
  correct_steps int not null default 0,
  critical_misses int not null default 0,
  answers jsonb not null default '[]',
  notes text
);
create index drill_runs_emp_idx on drill_runs(employee_id, started_at desc);

-- automatically generated development plans carry a key (topic / plan / month)
alter table development_plans add column auto_key text;
create unique index development_plans_auto_idx on development_plans(employee_id, auto_key) where auto_key is not null and archived_at is null;

-- attachments on emergency plans and library topics (procedures as PDF / images)
alter table attachments drop constraint if exists attachments_entity_type_check;
alter table attachments add constraint attachments_entity_type_check check (entity_type in
  ('task','employee','employee_skill','handover','leave','plan','enrollment','idea','review','emergency_plan','kb_topic'));

-- ---------------------------------------------------------------------
-- Validation
-- ---------------------------------------------------------------------
create or replace function app.question_before() returns trigger
language plpgsql set search_path = public, app as $$
declare n int; i int;
begin
  new.choices := coalesce(new.choices, '[]'::jsonb);
  if jsonb_typeof(new.choices) <> 'array' then raise exception 'الخيارات يجب أن تكون قائمة'; end if;
  -- drop empty choices
  new.choices := coalesce((select jsonb_agg(to_jsonb(trim(x))) from jsonb_array_elements_text(new.choices) x where trim(x) <> ''), '[]'::jsonb);
  n := jsonb_array_length(new.choices);
  new.correct := coalesce(new.correct, '{}');
  if new.qtype = 'true_false' then
    new.choices := '["صح","خطأ"]'::jsonb;
    if array_length(new.correct, 1) is distinct from 1 or new.correct[1] not in (0, 1) then
      raise exception 'حدد هل العبارة صحيحة أم خاطئة';
    end if;
  elsif new.qtype = 'mcq' then
    if n < 2 or n > 8 then raise exception 'سؤال الاختيار يحتاج من خيارين إلى ثمانية خيارات'; end if;
    if coalesce(array_length(new.correct, 1), 0) = 0 then raise exception 'حدد الإجابة الصحيحة'; end if;
    foreach i in array new.correct loop
      if i < 0 or i >= n then raise exception 'رقم الإجابة الصحيحة خارج الخيارات'; end if;
    end loop;
    new.correct := (select array_agg(distinct x order by x) from unnest(new.correct) x);
  else
    if coalesce(trim(new.model_answer), '') = '' then raise exception 'السؤال المفتوح يحتاج إجابة نموذجية'; end if;
    new.choices := '[]'::jsonb; new.correct := '{}';
  end if;
  return new;
end $$;
create trigger trg_quiz_questions_before before insert or update on quiz_questions for each row execute function app.question_before();

create or replace function app.drill_step_before() returns trigger
language plpgsql set search_path = public, app as $$
declare n int;
begin
  new.choices := coalesce((select jsonb_agg(to_jsonb(trim(x))) from jsonb_array_elements_text(coalesce(new.choices, '[]'::jsonb)) x where trim(x) <> ''), '[]'::jsonb);
  n := jsonb_array_length(new.choices);
  if n < 2 or n > 6 then raise exception 'كل خطوة تحتاج من خيارين إلى ستة خيارات'; end if;
  if new.correct < 0 or new.correct >= n then raise exception 'رقم الإجابة الصحيحة خارج الخيارات'; end if;
  return new;
end $$;
create trigger trg_drill_steps_before before insert or update on drill_steps for each row execute function app.drill_step_before();

-- triggers: touch + audit + RLS
do $$
declare t text;
begin
  foreach t in array array['kb_topics','emergency_plans','emergency_steps','emergency_exercises','quiz_questions','drill_scenarios','drill_steps'] loop
    execute format('create trigger trg_%s_touch before insert or update on %I for each row execute function app.touch_row()', t, t);
    execute format('create trigger trg_%s_audit after insert or update or delete on %I for each row execute function app.audit()', t, t);
  end loop;
  execute 'create trigger trg_review_cards_touch before insert or update on review_cards for each row execute function app.touch_row()';
  foreach t in array array['kb_topics','emergency_plans','emergency_steps','emergency_exercises','quiz_questions','drill_scenarios','drill_steps',
                           'review_cards','quiz_attempts','drill_runs','plan_acknowledgements'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Policies: content is read by everyone; answers only by content managers.
-- Practice, drills and acknowledgements are written only through functions below.
-- ---------------------------------------------------------------------
create policy sel on kb_topics for select to app_user using (app.uid() is not null);
create policy ins on kb_topics for insert to app_user with check (app.has_perm('knowledge.manage'));
create policy upd on kb_topics for update to app_user using (app.has_perm('knowledge.manage'));

create policy sel on emergency_plans for select to app_user using (app.uid() is not null);
create policy ins on emergency_plans for insert to app_user with check (app.has_perm('knowledge.manage'));
create policy upd on emergency_plans for update to app_user using (app.has_perm('knowledge.manage'));
create policy sel on emergency_steps for select to app_user using (app.uid() is not null);
create policy ins on emergency_steps for insert to app_user with check (app.has_perm('knowledge.manage'));
create policy upd on emergency_steps for update to app_user using (app.has_perm('knowledge.manage'));

create policy sel on emergency_exercises for select to app_user using (app.uid() is not null);
create policy ins on emergency_exercises for insert to app_user with check (app.has_perm('knowledge.manage') and (site_id is null or app.can_manage_site(site_id) or app.is_manager_global()));
create policy upd on emergency_exercises for update to app_user using (app.has_perm('knowledge.manage') and (site_id is null or app.can_manage_site(site_id) or app.is_manager_global()));

create policy sel on quiz_questions for select to app_user using (app.has_perm('knowledge.manage'));
create policy ins on quiz_questions for insert to app_user with check (app.has_perm('knowledge.manage'));
create policy upd on quiz_questions for update to app_user using (app.has_perm('knowledge.manage'));

create policy sel on drill_scenarios for select to app_user using (app.uid() is not null);
create policy ins on drill_scenarios for insert to app_user with check (app.has_perm('knowledge.manage'));
create policy upd on drill_scenarios for update to app_user using (app.has_perm('knowledge.manage'));
create policy sel on drill_steps for select to app_user using (app.has_perm('knowledge.manage'));
create policy ins on drill_steps for insert to app_user with check (app.has_perm('knowledge.manage'));
create policy upd on drill_steps for update to app_user using (app.has_perm('knowledge.manage'));

create policy sel on review_cards for select to app_user using (app.can_see_employee(employee_id));
create policy sel on quiz_attempts for select to app_user using (app.can_see_employee(employee_id));
create policy sel on drill_runs for select to app_user using (app.can_see_employee(employee_id));
create policy sel on plan_acknowledgements for select to app_user using (app.can_see_employee(employee_id));

grant select, insert, update on kb_topics, emergency_plans, emergency_steps, emergency_exercises, quiz_questions, drill_scenarios, drill_steps to app_user;
grant select on review_cards, quiz_attempts, drill_runs, plan_acknowledgements to app_user;

-- attachments: everyone can read plan / topic files; only content managers upload them
create or replace function app.can_see_entity(etype text, eid uuid) returns boolean
language plpgsql stable security definer set search_path = public, app as $$
begin
  case etype
    when 'task' then return app.can_see_task(eid);
    when 'employee' then return app.can_see_employee(eid);
    when 'employee_skill' then return app.can_see_employee((select employee_id from employee_skills where id = eid));
    when 'handover' then return app.can_see_site((select site_id from shift_handover_reports where id = eid));
    when 'leave' then return app.can_see_employee((select employee_id from leave_requests where id = eid));
    when 'plan' then return app.can_see_employee((select employee_id from development_plans where id = eid));
    when 'enrollment' then return app.can_see_employee((select employee_id from training_enrollments where id = eid));
    when 'idea' then return exists (select 1 from improvement_ideas i where i.id = eid and
         (i.site_id is null or app.can_see_site(i.site_id) or i.submitted_by_employee_id = app.my_employee_id()));
    when 'review' then return exists (select 1 from performance_reviews r where r.id = eid and
         (app.can_manage_employee(r.employee_id) or app.is_global() or (r.employee_id = app.my_employee_id() and r.status <> 'draft')));
    when 'emergency_plan' then return app.uid() is not null and exists (select 1 from emergency_plans where id = eid);
    when 'kb_topic' then return app.uid() is not null and exists (select 1 from kb_topics where id = eid);
    else return false;
  end case;
end $$;
create policy ins_knowledge on attachments as restrictive for insert to app_user
  with check (entity_type not in ('emergency_plan','kb_topic') or app.has_perm('knowledge.manage'));

-- ---------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------
create or replace function app.topic_question_count(p_topic uuid) returns int
language sql stable security definer set search_path = public, app as $$
  select count(*)::int from quiz_questions where topic_id = p_topic and archived_at is null and active
$$;
create or replace function app.scenario_step_count(p_scn uuid) returns int
language sql stable security definer set search_path = public, app as $$
  select count(*)::int from drill_steps where scenario_id = p_scn and archived_at is null
$$;
-- employees a plan applies to (active, matching site)
create or replace function app.plan_applies_to(p_plan uuid, p_emp uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (select 1 from emergency_plans p, employees e where p.id = p_plan and e.id = p_emp
                 and (p.site_id is null or p.site_id = e.primary_site_id
                      or p.site_id = (select parent_site_id from sites where id = e.primary_site_id)))
$$;

create view v_kb_topics with (security_invoker = true) as
  select t.*, pt.name as parent_name, s.name as site_name,
         app.topic_question_count(t.id) as question_count,
         (select coalesce(array_agg(k.name order by k.name), '{}') from skills k where k.id = any(t.skill_ids)) as skill_names
  from kb_topics t left join kb_topics pt on pt.id = t.parent_id left join sites s on s.id = t.site_id;

create view v_quiz_questions with (security_invoker = true) as
  select q.*, t.name as topic_name, t.kind as topic_kind, k.name as skill_name, p.title as plan_title,
         (select count(*)::int from quiz_attempts a where a.question_id = q.id) as attempts,
         (select round(100.0 * avg(case a.result when 'correct' then 1 when 'partial' then 0.5 else 0 end))::int
            from quiz_attempts a where a.question_id = q.id) as accuracy
  from quiz_questions q left join kb_topics t on t.id = q.topic_id left join skills k on k.id = q.skill_id
  left join emergency_plans p on p.id = q.emergency_plan_id;

create view v_drill_scenarios with (security_invoker = true) as
  select d.*, t.name as topic_name, p.title as plan_title, k.name as skill_name,
         app.scenario_step_count(d.id) as steps_count,
         (select count(*)::int from drill_runs r where r.scenario_id = d.id and r.finished_at is not null) as runs_count,
         (select max(r.finished_at) from drill_runs r where r.scenario_id = d.id and r.employee_id = app.my_employee_id()) as my_last_run
  from drill_scenarios d left join kb_topics t on t.id = d.topic_id left join emergency_plans p on p.id = d.emergency_plan_id
  left join skills k on k.id = d.skill_id;

create view v_drill_runs with (security_invoker = true) as
  select r.*, e.full_name as employee_name, e.employee_number, e.primary_site_id as site_id, d.title as scenario_title,
         case when r.total_steps > 0 then round(100.0 * r.correct_steps / r.total_steps)::int end as score
  from drill_runs r join employees e on e.id = r.employee_id join drill_scenarios d on d.id = r.scenario_id;

create view v_emergency_plans with (security_invoker = true) as
  select p.*, s.name as site_name, t.name as topic_name,
         (select count(*)::int from emergency_steps x where x.plan_id = p.id and x.archived_at is null) as steps_count,
         (select count(*)::int from plan_acknowledgements a where a.plan_id = p.id and a.version = p.version) as ack_count,
         exists (select 1 from plan_acknowledgements a where a.plan_id = p.id and a.version = p.version
                 and a.employee_id = app.my_employee_id()) as my_ack,
         (p.published_at is not null and p.active and (p.last_reviewed_at is null or p.last_reviewed_at + make_interval(months => p.review_every_months) < current_date)) as review_due
  from emergency_plans p left join sites s on s.id = p.site_id left join kb_topics t on t.id = p.topic_id;

create view v_emergency_steps with (security_invoker = true) as
  select x.*, p.title as plan_title from emergency_steps x join emergency_plans p on p.id = x.plan_id;

create view v_plan_acknowledgements with (security_invoker = true) as
  select a.*, e.full_name as employee_name, e.employee_number, e.primary_site_id as site_id, p.title as plan_title,
         (a.version = p.version) as is_current
  from plan_acknowledgements a join employees e on e.id = a.employee_id join emergency_plans p on p.id = a.plan_id;

create view v_emergency_exercises with (security_invoker = true) as
  select x.*, p.title as plan_title, p.kind as plan_kind, g.code as group_code, s.name as site_name,
         coalesce(array_length(x.participant_ids, 1), 0) as participants_count,
         (select coalesce(array_agg(d.full_name order by d.full_name), '{}') from employee_directory d where d.id = any(x.participant_ids)) as participant_names,
         (x.status = 'planned' and x.planned_date < current_date) as is_late
  from emergency_exercises x left join emergency_plans p on p.id = x.plan_id
  left join shift_groups g on g.id = x.group_id left join sites s on s.id = x.site_id;

drop view v_development_plans;
create view v_development_plans with (security_invoker = true) as
  select p.*, e.full_name as employee_name, e.employee_number, e.primary_site_id as site_id, s.name as site_name,
         k.name as target_skill_name, m.full_name as mentor_name, c.name as course_name,
         (p.status not in ('completed') and p.end_date < current_date) as is_late,
         (p.auto_key is not null) as is_auto
  from development_plans p join employees e on e.id = p.employee_id
  left join sites s on s.id = e.primary_site_id left join skills k on k.id = p.target_skill_id
  left join employee_directory m on m.id = p.mentor_employee_id left join training_courses c on c.id = p.course_id;

grant select on v_kb_topics, v_quiz_questions, v_drill_scenarios, v_drill_runs, v_emergency_plans, v_emergency_steps,
  v_plan_acknowledgements, v_emergency_exercises, v_development_plans to app_user;

-- ---------------------------------------------------------------------
-- Practice engine
-- ---------------------------------------------------------------------
-- Leitner intervals in days for boxes 1..5
create or replace function app.box_interval(p_box int) returns int
language sql immutable as $$ select (array[1, 3, 7, 14, 30])[greatest(1, least(5, p_box))] $$;

create or replace function app.require_employee() returns uuid
language plpgsql stable security definer set search_path = public, app as $$
declare e uuid := app.my_employee_id();
begin
  if e is null then raise exception 'حسابك غير مرتبط بملف موظف، اطلب من مدير النظام ربطه' using errcode = '42501'; end if;
  return e;
end $$;

-- topic and all its sub-topics
create or replace function app.topic_tree(p_topic uuid) returns setof uuid
language sql stable security definer set search_path = public, app as $$
  with recursive t as (select id from kb_topics where id = p_topic
                       union select k.id from kb_topics k join t on k.parent_id = t.id where k.archived_at is null)
  select id from t
$$;

-- question as shown to the employee (no answers)
create or replace function app.question_public(q quiz_questions) returns jsonb
language sql stable security definer set search_path = public, app as $$
  select jsonb_build_object('id', q.id, 'qtype', q.qtype, 'prompt', q.prompt, 'choices', q.choices,
    'multi', coalesce(array_length(q.correct, 1), 0) > 1, 'difficulty', q.difficulty,
    'topic_name', (select name from kb_topics where id = q.topic_id),
    'skill_name', (select name from skills where id = q.skill_id),
    'box', (select box from review_cards c where c.question_id = q.id and c.employee_id = app.my_employee_id()))
$$;

-- questions relevant to an employee: active, and the topic is for all sites or the employee's site
create or replace function app.question_relevant(q quiz_questions, p_emp uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select q.active and q.archived_at is null and (q.topic_id is null or exists (
    select 1 from kb_topics t, employees e where t.id = q.topic_id and e.id = p_emp and t.archived_at is null
      and (t.site_id is null or t.site_id = e.primary_site_id or t.site_id = (select parent_site_id from sites where id = e.primary_site_id))))
$$;

-- p_mode: daily (due cards, then new questions weighted to weak skills) | topic (one topic) | review (cards answered wrong)
create or replace function app.practice_set(p_mode text default 'daily', p_topic uuid default null, p_count int default 5)
returns jsonb language plpgsql stable security definer set search_path = public, app as $$
declare emp uuid := app.require_employee(); n int := greatest(1, least(coalesce(p_count, 5), 30)); ids uuid[];
begin
  if p_mode = 'topic' then
    if p_topic is null then raise exception 'اختر الموضوع'; end if;
    select array_agg(id) into ids from (
      select q.id from quiz_questions q left join review_cards c on c.question_id = q.id and c.employee_id = emp
      where q.topic_id in (select app.topic_tree(p_topic)) and app.question_relevant(q, emp)
      order by (c.id is not null and c.due_on <= current_date) desc, coalesce(c.box, 0), random() limit n) x;
  elsif p_mode = 'review' then
    select array_agg(id) into ids from (
      select q.id from review_cards c join quiz_questions q on q.id = c.question_id
      where c.employee_id = emp and c.last_result in ('wrong','partial') and app.question_relevant(q, emp)
      order by c.last_answered_at desc limit n) x;
  else
    select array_agg(id) into ids from (
      (select q.id, 0 as pri, c.box::numeric as ord from review_cards c join quiz_questions q on q.id = c.question_id
        where c.employee_id = emp and c.due_on <= current_date and app.question_relevant(q, emp)
        order by c.box, c.due_on limit n)
      union all
      (select q.id, 1, (case when q.skill_id is not null and coalesce((select level from employee_skills s where s.employee_id = emp
                                and s.skill_id = q.skill_id and s.archived_at is null), 0) < 3 then 0 else 1 end)
                       + case when q.emergency_plan_id is not null then 0 else 0.5 end + random()
        from quiz_questions q
        where app.question_relevant(q, emp) and not exists (select 1 from review_cards c where c.question_id = q.id and c.employee_id = emp)
        order by 3 limit n)
      order by pri, ord limit n) x;
  end if;
  return coalesce((select jsonb_agg(app.question_public(q) order by array_position(ids, q.id)) from quiz_questions q where q.id = any(ids)), '[]'::jsonb);
end $$;

-- Record an answer. MCQ / true-false are graded here; for open questions call first with p_self = null
-- to get the model answer, then again with p_self in ('correct','partial','wrong') (self-assessment).
create or replace function app.quiz_answer(p_question uuid, p_chosen int[] default null, p_open text default null,
                                           p_self text default null, p_source text default 'daily')
returns jsonb language plpgsql security definer set search_path = public, app as $$
declare emp uuid := app.require_employee(); q quiz_questions; res text; c review_cards; nb int;
begin
  select * into q from quiz_questions where id = p_question;
  if q.id is null or not app.question_relevant(q, emp) then raise exception 'السؤال غير متاح'; end if;
  if q.qtype = 'open' then
    if p_self is null then
      return jsonb_build_object('reveal', true, 'model_answer', q.model_answer, 'explanation', q.explanation);
    end if;
    if p_self not in ('correct','partial','wrong') then raise exception 'تقييم غير صالح'; end if;
    res := p_self;
  else
    if p_chosen is null or coalesce(array_length(p_chosen, 1), 0) = 0 then raise exception 'اختر إجابة'; end if;
    res := case when (select array_agg(distinct x order by x) from unnest(p_chosen) x) = q.correct then 'correct' else 'wrong' end;
  end if;

  insert into quiz_attempts(employee_id, question_id, source, chosen, open_answer, result)
  values (emp, q.id, case when p_source in ('daily','topic','review') then p_source else 'daily' end, p_chosen, left(p_open, 4000), res);

  select * into c from review_cards where employee_id = emp and question_id = q.id for update;
  nb := case res
          when 'correct' then case when c.id is null then 2 else least(c.box + 1, 5) end
          when 'partial' then coalesce(c.box, 1)
          else 1 end;
  insert into review_cards(employee_id, question_id, box, due_on, correct_count, wrong_count, last_result, last_answered_at)
  values (emp, q.id, nb, current_date + app.box_interval(nb), (res = 'correct')::int, (res = 'wrong')::int, res, now())
  on conflict (employee_id, question_id) do update set
    box = excluded.box, due_on = excluded.due_on, last_result = excluded.last_result, last_answered_at = excluded.last_answered_at,
    correct_count = review_cards.correct_count + excluded.correct_count, wrong_count = review_cards.wrong_count + excluded.wrong_count;

  return jsonb_build_object('result', res, 'correct', q.correct, 'model_answer', q.model_answer, 'explanation', q.explanation,
                            'box', nb, 'due_on', current_date + app.box_interval(nb));
end $$;

-- ---------------------------------------------------------------------
-- Mental simulation runs
-- ---------------------------------------------------------------------
create or replace function app.drill_start(p_scenario uuid) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare emp uuid := app.require_employee(); d drill_scenarios; rid uuid; n int;
begin
  select * into d from drill_scenarios where id = p_scenario and archived_at is null and active;
  if d.id is null then raise exception 'السيناريو غير متاح'; end if;
  n := app.scenario_step_count(d.id);
  if n = 0 then raise exception 'لا توجد خطوات في هذا السيناريو بعد'; end if;
  insert into drill_runs(employee_id, scenario_id, total_steps) values (emp, d.id, n) returning id into rid;
  return jsonb_build_object('run_id', rid, 'title', d.title, 'situation', d.situation, 'est_minutes', d.est_minutes,
    'plan_id', d.emergency_plan_id,
    'steps', (select jsonb_agg(jsonb_build_object('step_no', s.step_no, 'situation', s.situation, 'prompt', s.prompt, 'choices', s.choices)
                               order by s.step_no)
              from drill_steps s where s.scenario_id = d.id and s.archived_at is null));
end $$;

create or replace function app.drill_answer(p_run uuid, p_step int, p_choice int) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare emp uuid := app.require_employee(); r drill_runs; s drill_steps; ok boolean; done boolean;
begin
  select * into r from drill_runs where id = p_run for update;
  if r.id is null or r.employee_id <> emp then raise exception 'التمرين غير موجود'; end if;
  if r.finished_at is not null then raise exception 'انتهى هذا التمرين'; end if;
  select * into s from drill_steps where scenario_id = r.scenario_id and step_no = p_step and archived_at is null;
  if s.id is null then raise exception 'الخطوة غير موجودة'; end if;
  if exists (select 1 from jsonb_array_elements(r.answers) a where (a->>'step_no')::int = p_step) then
    raise exception 'تمت الإجابة على هذه الخطوة';
  end if;
  ok := p_choice = s.correct;
  update drill_runs set
    answers = answers || jsonb_build_array(jsonb_build_object('step_no', p_step, 'choice', p_choice, 'correct', ok, 'critical', s.critical)),
    correct_steps = correct_steps + ok::int,
    critical_misses = critical_misses + (s.critical and not ok)::int
  where id = r.id returning * into r;
  done := jsonb_array_length(r.answers) >= r.total_steps;
  if done then update drill_runs set finished_at = now() where id = r.id; end if;
  return jsonb_build_object('correct', ok, 'correct_choice', s.correct, 'explanation', s.explanation, 'critical', s.critical,
    'finished', done, 'correct_steps', r.correct_steps, 'total_steps', r.total_steps, 'critical_misses', r.critical_misses);
end $$;

-- ---------------------------------------------------------------------
-- Emergency plans: acknowledge, publish a new version
-- ---------------------------------------------------------------------
create or replace function app.plan_acknowledge(p_plan uuid) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare emp uuid := app.require_employee(); v int;
begin
  select version into v from emergency_plans where id = p_plan and archived_at is null and active;
  if v is null then raise exception 'الخطة غير متاحة'; end if;
  insert into plan_acknowledgements(plan_id, employee_id, version) values (p_plan, emp, v) on conflict do nothing;
  update development_plans set status = 'completed', progress = 100,
         practical_result = 'تم الاطلاع على الخطة والإقرار بها (النسخة ' || v || ')'
  where employee_id = emp and auto_key = 'ack:' || p_plan and archived_at is null and status <> 'completed';
  return jsonb_build_object('version', v);
end $$;

create or replace function app.plan_publish(p_plan uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare p emergency_plans; u uuid; n int := 0;
begin
  if not app.has_perm('knowledge.manage') then raise exception 'ليست لديك صلاحية' using errcode = '42501'; end if;
  select * into p from emergency_plans where id = p_plan and archived_at is null for update;
  if p.id is null then raise exception 'الخطة غير موجودة'; end if;
  if not exists (select 1 from emergency_steps where plan_id = p.id and archived_at is null) then
    raise exception 'أضف خطوات الإجراء قبل النشر';
  end if;
  perform set_config('app.reason', coalesce(p_note, 'نشر نسخة جديدة'), true);
  update emergency_plans set version = case when published_at is null then version else version + 1 end,
         published_at = now(), last_reviewed_at = current_date, active = true
  where id = p.id returning * into p;
  for u in select x.id from users x join employees e on e.id = x.employee_id
           where x.is_active and x.archived_at is null and e.archived_at is null and app.plan_applies_to(p.id, e.id) loop
    perform app.notify(u, 'emergency_plan', 'خطة طوارئ تحتاج اطلاعك: ' || p.title,
      'النسخة ' || p.version || coalesce(' – ' || nullif(trim(p_note), ''), ''), '/training?tab=emergency&plan=' || p.id,
      'plan:' || p.id || ':' || p.version);
    n := n + 1;
  end loop;
  return jsonb_build_object('version', p.version, 'notified', n);
end $$;

-- ---------------------------------------------------------------------
-- Summaries
-- ---------------------------------------------------------------------
-- consecutive days (Riyadh time) with at least one answer or finished drill, ending today or yesterday
create or replace function app.training_streak(p_emp uuid) returns int
language plpgsql stable security definer set search_path = public, app as $$
declare d date := (now() at time zone 'Asia/Riyadh')::date; n int := 0;
begin
  if not exists (select 1 from quiz_attempts where employee_id = p_emp and (answered_at at time zone 'Asia/Riyadh')::date = d)
     and not exists (select 1 from drill_runs where employee_id = p_emp and (finished_at at time zone 'Asia/Riyadh')::date = d) then
    d := d - 1;
  end if;
  loop
    exit when not exists (select 1 from quiz_attempts where employee_id = p_emp and (answered_at at time zone 'Asia/Riyadh')::date = d)
          and not exists (select 1 from drill_runs where employee_id = p_emp and (finished_at at time zone 'Asia/Riyadh')::date = d);
    n := n + 1; d := d - 1;
    exit when n >= 366;
  end loop;
  return n;
end $$;

create or replace function app.training_summary(p_emp uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare emp uuid := coalesce(p_emp, app.my_employee_id()); out jsonb;
begin
  if emp is null then return null; end if;
  if not app.can_see_employee(emp) then raise exception 'ليست لديك صلاحية' using errcode = '42501'; end if;
  with a as (select * from quiz_attempts where employee_id = emp and answered_at > now() - interval '30 days')
  select jsonb_build_object(
    'employee_id', emp,
    'due_now', (select count(*) from review_cards c join quiz_questions q on q.id = c.question_id
                where c.employee_id = emp and c.due_on <= current_date and app.question_relevant(q, emp)),
    'new_available', (select count(*) from quiz_questions q where app.question_relevant(q, emp)
                      and not exists (select 1 from review_cards c where c.question_id = q.id and c.employee_id = emp)),
    'cards', (select count(*) from review_cards where employee_id = emp),
    'mastered', (select count(*) from review_cards where employee_id = emp and box >= 4),
    'attempts_30d', (select count(*) from a),
    'accuracy_30d', (select round(100.0 * avg(case result when 'correct' then 1 when 'partial' then 0.5 else 0 end))::int from a),
    'answered_today', (select count(*) from quiz_attempts where employee_id = emp
                       and (answered_at at time zone 'Asia/Riyadh')::date = (now() at time zone 'Asia/Riyadh')::date),
    'streak_days', app.training_streak(emp),
    'weak_topics', (select coalesce(jsonb_agg(w order by w.accuracy), '[]') from (
        select t.id, t.name, count(*) attempts,
               round(100.0 * avg(case x.result when 'correct' then 1 when 'partial' then 0.5 else 0 end))::int accuracy
        from quiz_attempts x join quiz_questions q on q.id = x.question_id join kb_topics t on t.id = q.topic_id
        where x.employee_id = emp and x.answered_at > now() - interval '60 days'
        group by t.id, t.name having count(*) >= 3 and avg(case x.result when 'correct' then 1 when 'partial' then 0.5 else 0 end) < 0.7
        order by 4 limit 5) w),
    'drills_30d', (select count(*) from drill_runs where employee_id = emp and finished_at > now() - interval '30 days'),
    'drill_avg_30d', (select round(100.0 * avg(correct_steps::numeric / nullif(total_steps, 0)))::int from drill_runs
                      where employee_id = emp and finished_at > now() - interval '30 days'),
    'pending_acks', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'kind', p.kind, 'version', p.version) order by p.title), '[]')
                     from emergency_plans p where p.archived_at is null and p.active and p.published_at is not null
                       and app.plan_applies_to(p.id, emp)
                       and not exists (select 1 from plan_acknowledgements k where k.plan_id = p.id and k.employee_id = emp and k.version = p.version)),
    'auto_plans_open', (select count(*) from development_plans where employee_id = emp and auto_key is not null
                        and archived_at is null and status <> 'completed')
  ) into out;
  return out;
end $$;

-- Team overview for supervisors / managers (only employees the caller may see)
create or replace function app.training_overview(p_site uuid default null, p_group uuid default null)
returns table (employee_id uuid, full_name text, employee_number text, site_name text, group_code text,
               attempts_30d int, accuracy_30d int, due_now int, mastered int, drills_30d int, drill_avg_30d int,
               pending_acks int, last_activity timestamptz, weakest_topic text)
language sql stable security definer set search_path = public, app as $$
  select e.id, e.full_name, e.employee_number, s.name, g.code,
    (select count(*)::int from quiz_attempts a where a.employee_id = e.id and a.answered_at > now() - interval '30 days'),
    (select round(100.0 * avg(case a.result when 'correct' then 1 when 'partial' then 0.5 else 0 end))::int
       from quiz_attempts a where a.employee_id = e.id and a.answered_at > now() - interval '30 days'),
    (select count(*)::int from review_cards c where c.employee_id = e.id and c.due_on <= current_date),
    (select count(*)::int from review_cards c where c.employee_id = e.id and c.box >= 4),
    (select count(*)::int from drill_runs r where r.employee_id = e.id and r.finished_at > now() - interval '30 days'),
    (select round(100.0 * avg(r.correct_steps::numeric / nullif(r.total_steps, 0)))::int from drill_runs r
       where r.employee_id = e.id and r.finished_at > now() - interval '30 days'),
    (select count(*)::int from emergency_plans p where p.archived_at is null and p.active and p.published_at is not null
       and app.plan_applies_to(p.id, e.id)
       and not exists (select 1 from plan_acknowledgements k where k.plan_id = p.id and k.employee_id = e.id and k.version = p.version)),
    greatest((select max(a.answered_at) from quiz_attempts a where a.employee_id = e.id),
             (select max(r.started_at) from drill_runs r where r.employee_id = e.id)),
    (select t.name from quiz_attempts a join quiz_questions q on q.id = a.question_id join kb_topics t on t.id = q.topic_id
       where a.employee_id = e.id and a.answered_at > now() - interval '60 days'
       group by t.name having count(*) >= 3
       order by avg(case a.result when 'correct' then 1 when 'partial' then 0.5 else 0 end) limit 1)
  from employees e left join sites s on s.id = e.primary_site_id left join shift_groups g on g.id = e.group_id
  where e.archived_at is null and e.status in ('active','on_leave')
    and app.uid() is not null and (app.is_global() or app.can_manage_employee(e.id))
    and (p_site is null or e.primary_site_id = p_site) and (p_group is null or e.group_id = p_group)
  order by e.full_name
$$;

-- ---------------------------------------------------------------------
-- Self-renewing development plan
--   topic:<id>  accuracy < 70% (≥4 answers in 60 days) → study plan; completes at ≥ 85% (≥4 answers in 30 days)
--   ack:<id>    emergency plan published > 3 days ago and not acknowledged → completes on acknowledgement
--   drill:YYYY-MM  no mental-simulation drill this month → completes when one is finished
-- Runs from the background job for everyone, or by a supervisor for one employee.
-- ---------------------------------------------------------------------
create or replace function app.refresh_auto_plans(p_emp uuid default null) returns int
language plpgsql security definer set search_path = public, app as $$
declare e record; w record; n int := 0; k text; pid uuid; prog int; mon text := to_char(current_date, 'YYYY-MM'); u uuid;
begin
  if app.uid() is not null and not (p_emp is not null and app.can_manage_employee(p_emp) and app.has_perm('training.manage')) then
    raise exception 'ليست لديك صلاحية' using errcode = '42501';
  end if;
  for e in select x.id, x.primary_site_id from employees x
           where x.archived_at is null and x.status = 'active' and (p_emp is null or x.id = p_emp)
             and (p_emp is not null or exists (select 1 from users y where y.employee_id = x.id and y.is_active and y.archived_at is null)) loop
    u := app.employee_user(e.id);
    -- 1) weak topics
    for w in select t.id, t.name, t.skill_ids,
                    avg(case a.result when 'correct' then 1 when 'partial' then 0.5 else 0 end) acc, count(*) cnt,
                    (select q2.skill_id from quiz_questions q2 where q2.topic_id = t.id and q2.skill_id is not null limit 1) qskill
             from quiz_attempts a join quiz_questions q on q.id = a.question_id join kb_topics t on t.id = q.topic_id
             where a.employee_id = e.id and a.answered_at > now() - interval '60 days'
             group by t.id, t.name, t.skill_ids having count(*) >= 4 loop
      k := 'topic:' || w.id;
      prog := least(100, round(w.acc / 0.85 * 100))::int;
      select id into pid from development_plans where employee_id = e.id and auto_key = k and archived_at is null and status <> 'completed';
      if w.acc < 0.7 then
        if pid is null and not exists (select 1 from development_plans where employee_id = e.id and auto_key = k and archived_at is null) then
          insert into development_plans(employee_id, goal, target_skill_id, method, start_date, end_date, status, progress, auto_key, supervisor_comment)
          values (e.id, left('رفع الإتقان في: ' || w.name, 500), coalesce(w.skill_ids[1], w.qskill), 'procedure_study',
                  current_date, current_date + 30, 'in_progress', prog, k,
                  'خطة تلقائية: الدقة ' || round(w.acc * 100) || '% في آخر ٦٠ يومًا. المطلوب تمرين يومي على أسئلة هذا الموضوع ومراجعة الإجراء حتى تتجاوز ٨٥٪.');
          perform app.notify(u, 'training', 'خطة تطوير تلقائية جديدة', 'رفع الإتقان في: ' || w.name, '/training', 'auto:' || e.id || ':' || k);
          n := n + 1;
        elsif pid is not null then
          update development_plans set progress = prog where id = pid and progress <> prog;
        elsif exists (select 1 from development_plans where employee_id = e.id and auto_key = k and archived_at is null and status = 'completed') then
          -- weakness came back after completion: reopen as a new cycle
          update development_plans set auto_key = k || ':' || to_char(coalesce(updated_at, now()), 'YYYYMMDDHH24MISS')
          where employee_id = e.id and auto_key = k and archived_at is null and status = 'completed';
          insert into development_plans(employee_id, goal, target_skill_id, method, start_date, end_date, status, progress, auto_key, supervisor_comment)
          values (e.id, left('رفع الإتقان في: ' || w.name, 500), coalesce(w.skill_ids[1], w.qskill), 'procedure_study',
                  current_date, current_date + 30, 'in_progress', prog, k,
                  'خطة تلقائية متجددة: انخفضت الدقة إلى ' || round(w.acc * 100) || '% بعد اكتمال الخطة السابقة.');
          n := n + 1;
        end if;
      elsif pid is not null then
        if (select avg(case a.result when 'correct' then 1 when 'partial' then 0.5 else 0 end) >= 0.85 and count(*) >= 4
            from quiz_attempts a join quiz_questions q on q.id = a.question_id
            where a.employee_id = e.id and q.topic_id = w.id and a.answered_at > now() - interval '30 days') then
          update development_plans set status = 'completed', progress = 100,
                 practical_result = 'اكتملت تلقائيًا: الدقة ٨٥٪ أو أكثر في آخر ٣٠ يومًا. رفع مستوى المهارة يتم بعد تقييم عملي من المشرف.'
          where id = pid;
        else
          update development_plans set progress = prog where id = pid and progress <> prog;
        end if;
      end if;
    end loop;

    -- 2) emergency plans not acknowledged
    for w in select p.id, p.title from emergency_plans p
             where p.archived_at is null and p.active and p.published_at < now() - interval '3 days' and app.plan_applies_to(p.id, e.id)
               and not exists (select 1 from plan_acknowledgements a where a.plan_id = p.id and a.employee_id = e.id and a.version = p.version) loop
      k := 'ack:' || w.id;
      if not exists (select 1 from development_plans where employee_id = e.id and auto_key = k and archived_at is null and status <> 'completed') then
        update development_plans set auto_key = k || ':' || to_char(now(), 'YYYYMMDDHH24MISS')
        where employee_id = e.id and auto_key = k and archived_at is null;
        insert into development_plans(employee_id, goal, method, start_date, end_date, status, progress, auto_key, supervisor_comment)
        values (e.id, left('قراءة خطة الطوارئ والإقرار بها: ' || w.title, 500), 'procedure_study', current_date, current_date + 7,
                'in_progress', 0, k, 'خطة تلقائية: صدرت نسخة من خطة الطوارئ ولم يتم الإقرار بها بعد.');
        perform app.notify(u, 'training', 'مطلوب الاطلاع على خطة طوارئ', w.title, '/training?tab=emergency&plan=' || w.id, 'auto:' || e.id || ':' || k || ':' || mon);
        n := n + 1;
      end if;
    end loop;

    -- 3) monthly mental-simulation drill
    k := 'drill:' || mon;
    if exists (select 1 from drill_scenarios where archived_at is null and active and app.scenario_step_count(id) > 0) then
      if exists (select 1 from drill_runs r where r.employee_id = e.id and r.finished_at >= date_trunc('month', current_date)) then
        update development_plans set status = 'completed', progress = 100, practical_result = 'تم إكمال تمرين تشغيل ذهني هذا الشهر.'
        where employee_id = e.id and auto_key = k and archived_at is null and status <> 'completed';
      elsif not exists (select 1 from development_plans where employee_id = e.id and auto_key = k and archived_at is null) then
        insert into development_plans(employee_id, goal, method, start_date, end_date, status, progress, auto_key, supervisor_comment)
        values (e.id, 'إكمال تمرين تشغيل ذهني واحد على الأقل هذا الشهر', 'procedure_study', current_date,
                (date_trunc('month', current_date) + interval '1 month - 1 day')::date, 'planned', 0, k,
                'خطة شهرية تلقائية تتجدد كل شهر.');
        n := n + 1;
      end if;
    end if;
  end loop;
  return n;
end $$;

-- Daily reminder for due questions (one notification per employee per day)
create or replace function app.training_reminders() returns int
language plpgsql security definer set search_path = public, app as $$
declare r record; n int := 0;
begin
  for r in select u.id uid, e.id emp, count(c.id) due
           from users u join employees e on e.id = u.employee_id
           join review_cards c on c.employee_id = e.id and c.due_on <= current_date
           where u.is_active and u.archived_at is null and e.archived_at is null and e.status = 'active'
           group by u.id, e.id having count(c.id) >= 3 loop
    perform app.notify(r.uid, 'training', 'تمرينك اليومي جاهز', r.due || ' أسئلة مستحقة للمراجعة اليوم', '/training',
                       'quiz:' || to_char(current_date, 'YYYY-MM-DD'));
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- Bulk import (from the Excel template or a JSON file) – knowledge.manage
--   {topics:[{kind,name,code,parent,description,key_points,quantity}],
--    questions:[{topic,qtype,prompt,choices:[],correct:[0-based],model_answer,explanation,difficulty}],
--    plans:[{title,kind,purpose,triggers,contacts,assembly_point,safety_equipment,steps:[{phase,action,role,time_hint,critical}]}],
--    scenarios:[{title,situation,topic,plan,difficulty,est_minutes,steps:[{situation,prompt,choices:[],correct,explanation,critical}]}]}
-- Topics are matched by code, then by name; a missing topic is created.
-- ---------------------------------------------------------------------
create or replace function app.find_topic(p_ref text, p_create boolean default true) returns uuid
language plpgsql security definer set search_path = public, app as $$
declare tid uuid;
begin
  if coalesce(trim(p_ref), '') = '' then return null; end if;
  select id into tid from kb_topics where archived_at is null and (lower(code) = lower(trim(p_ref)) or name = trim(p_ref)) order by (lower(code) = lower(trim(p_ref))) desc nulls last limit 1;
  if tid is null and p_create then
    insert into kb_topics(kind, name) values ('other', trim(p_ref)) returning id into tid;
  end if;
  return tid;
end $$;

create or replace function app.knowledge_import(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare x jsonb; s jsonb; tid uuid; pid uuid; did uuid; i int;
        nt int := 0; nq int := 0; np int := 0; nd int := 0;
begin
  if not app.has_perm('knowledge.manage') then raise exception 'ليست لديك صلاحية' using errcode = '42501'; end if;
  perform set_config('app.reason', 'استيراد محتوى التدريب', true);
  for x in select * from jsonb_array_elements(coalesce(p_data->'topics', '[]')) loop
    tid := app.find_topic(coalesce(nullif(x->>'code', ''), x->>'name'), false);
    if tid is null then
      insert into kb_topics(kind, name, code, parent_id, description, key_points, quantity)
      values (coalesce(nullif(x->>'kind', '')::kb_kind, 'equipment'), trim(x->>'name'), nullif(trim(x->>'code'), ''),
              app.find_topic(x->>'parent', false), x->>'description', x->>'key_points', nullif(x->>'quantity', '')::int);
      nt := nt + 1;
    end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_data->'plans', '[]')) loop
    insert into emergency_plans(title, kind, purpose, triggers, contacts, assembly_point, safety_equipment, topic_id)
    values (trim(x->>'title'), coalesce(nullif(x->>'kind', '')::emergency_kind, 'other'), x->>'purpose', x->>'triggers', x->>'contacts',
            x->>'assembly_point', x->>'safety_equipment', app.find_topic(x->>'topic', true))
    returning id into pid;
    i := 0;
    for s in select * from jsonb_array_elements(coalesce(x->'steps', '[]')) loop
      i := i + 1;
      insert into emergency_steps(plan_id, step_no, phase, action, role, time_hint, critical)
      values (pid, coalesce(nullif(s->>'step_no', '')::int, i), coalesce(nullif(s->>'phase', '')::emergency_phase, 'immediate'),
              trim(s->>'action'), s->>'role', s->>'time_hint', coalesce((s->>'critical')::boolean, false));
    end loop;
    np := np + 1;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_data->'questions', '[]')) loop
    insert into quiz_questions(topic_id, qtype, prompt, choices, correct, model_answer, explanation, difficulty, emergency_plan_id)
    values (app.find_topic(x->>'topic', true), coalesce(nullif(x->>'qtype', '')::question_type, 'mcq'), trim(x->>'prompt'),
            coalesce(x->'choices', '[]'),
            coalesce((select array_agg(v::int) from jsonb_array_elements_text(
                        case jsonb_typeof(x->'correct') when 'array' then x->'correct' when 'number' then jsonb_build_array(x->'correct') else '[]' end) v), '{}'),
            x->>'model_answer', x->>'explanation', coalesce(nullif(x->>'difficulty', '')::int, 2),
            (select id from emergency_plans where title = x->>'plan' and archived_at is null order by created_at desc limit 1));
    nq := nq + 1;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_data->'scenarios', '[]')) loop
    insert into drill_scenarios(title, situation, topic_id, emergency_plan_id, difficulty, est_minutes)
    values (trim(x->>'title'), trim(x->>'situation'), app.find_topic(x->>'topic', true),
            (select id from emergency_plans where title = x->>'plan' and archived_at is null order by created_at desc limit 1),
            coalesce(nullif(x->>'difficulty', '')::int, 2), coalesce(nullif(x->>'est_minutes', '')::int, 5))
    returning id into did;
    i := 0;
    for s in select * from jsonb_array_elements(coalesce(x->'steps', '[]')) loop
      i := i + 1;
      insert into drill_steps(scenario_id, step_no, situation, prompt, choices, correct, explanation, critical)
      values (did, i, s->>'situation', trim(s->>'prompt'), coalesce(s->'choices', '[]'), coalesce((s->>'correct')::int, 0),
              s->>'explanation', coalesce((s->>'critical')::boolean, false));
    end loop;
    nd := nd + 1;
  end loop;
  return jsonb_build_object('topics', nt, 'questions', nq, 'plans', np, 'scenarios', nd);
end $$;

grant execute on all functions in schema app to app_user;
