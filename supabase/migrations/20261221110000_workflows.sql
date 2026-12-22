-- Workflows, phase 1 (plano-workflows.md): rules that move NEW candidates between stages by themselves, and the record of what they did.
--  * workflows / workflow_jobs / workflow_runs: the browser never touches them; only the checked functions below do.
--  * The engine is a set of triggers on the results Nellio already stores. It moves the whole card with the same update a person makes, so the
--    stage triggers that already exist (AI interview, tests, human interview, rejection e-mail) do the rest.
--  * A failing rule never loses the application or the result that fired it: the move is undone and recorded as "failed".
-- Rollback: drop the five triggers *_workflow*, the functions workflow_* / *_workflow*, the three tables, and restore delete_custom_stage and save_board_settings.

-- 1) Tables -------------------------------------------------------------------------------------------------------
create table public.workflows (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  all_jobs boolean not null default false,
  signal text not null,
  signal_values text[] not null default '{}',
  target_status text not null,
  enabled boolean not null default false,
  active_since timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workflows_signal_check check (
    (signal = 'new_candidate' and cardinality(signal_values) = 0)
    or (signal in ('resume_level', 'culture_fit') and cardinality(signal_values) between 1 and 3 and signal_values <@ array['high', 'medium', 'low'])
    or (signal in ('ai_impression', 'human_impression') and cardinality(signal_values) between 1 and 3 and signal_values <@ array['positive', 'mixed', 'negative'])),
  constraint workflows_target_check check (
    target_status in ('failed', 'screening', 'team_fit', 'behavioral', 'skill_fit', 'ai_interview', 'interview', 'promising')
    or target_status ~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  constraint workflows_not_origin_check check (
    not (signal = 'ai_impression' and target_status = 'ai_interview') and not (signal = 'culture_fit' and target_status = 'team_fit')
    and not (signal = 'human_impression' and target_status = 'interview')),
  -- Owner decision: only a negative impression given by a person may send a candidate to Failed.
  constraint workflows_failed_check check (target_status <> 'failed' or (signal = 'human_impression' and signal_values = array['negative']))
);
create index workflows_workspace_idx on public.workflows (workspace_id, signal) where enabled;
create index workflows_workspace_created_idx on public.workflows (workspace_id, created_at);
create index workflows_created_by_idx on public.workflows (created_by);
create index workflows_updated_by_idx on public.workflows (updated_by);
create trigger workflows_set_updated_at before update on public.workflows for each row execute function public.set_updated_at();

create table public.workflow_jobs (
  workflow_id uuid not null references public.workflows(id) on delete cascade,
  flow_id uuid not null references public.application_flows(id) on delete cascade,
  active_since timestamptz,
  primary key (workflow_id, flow_id)
);
create index workflow_jobs_flow_idx on public.workflow_jobs (flow_id);

create table public.workflow_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  workflow_id uuid references public.workflows(id) on delete set null,
  rule_snapshot jsonb not null default '{}'::jsonb,
  flow_id uuid not null references public.application_flows(id) on delete cascade,
  applicant_id uuid not null references public.applicants(id) on delete cascade,
  candidate_email text not null,
  signal_value text,
  from_status text not null,
  to_status text not null,
  state text not null,
  error text,
  created_at timestamptz not null default now(),
  constraint workflow_runs_state_check check (state in ('moved', 'failed'))
);
-- A rule moves the same candidate at most once; a failed attempt does not count.
create unique index workflow_runs_once_idx on public.workflow_runs (workflow_id, flow_id, candidate_email) where state = 'moved';
create index workflow_runs_workspace_idx on public.workflow_runs (workspace_id, created_at desc, id desc);
create index workflow_runs_candidate_idx on public.workflow_runs (flow_id, candidate_email);
create index workflow_runs_applicant_idx on public.workflow_runs (applicant_id);

alter table public.workflows enable row level security;
alter table public.workflow_jobs enable row level security;
alter table public.workflow_runs enable row level security;
revoke all on public.workflows, public.workflow_jobs, public.workflow_runs from public, anon, authenticated;
grant all on public.workflows, public.workflow_jobs, public.workflow_runs to service_role;

-- 2) Small helpers (not callable from the browser) ----------------------------------------------------------------
create function public.workflow_origin(p_signal text) returns text language sql immutable set search_path to '' as $$
  select case p_signal when 'ai_impression' then 'ai_interview' when 'culture_fit' then 'team_fit' when 'human_impression' then 'interview' else 'new' end;
$$;

-- Is this column on the board? A standard column nobody configured follows the app's defaults (builder.js, standardApplicantStages).
create function public.workflow_stage_available(p_workspace_id uuid, p_status text) returns boolean
language sql stable security definer set search_path to '' as $$
  select case
    when p_status in ('new', 'failed') then true
    when p_status like 'custom:%' and not exists (select 1 from public.workspace_custom_stages c where c.workspace_id = p_workspace_id and 'custom:' || c.id::text = p_status) then false
    else coalesce((select (b.stage_enabled ->> p_status)::boolean from public.workspace_board_settings b where b.workspace_id = p_workspace_id),
                  p_status like 'custom:%' or p_status in ('screening', 'ai_interview', 'interview', 'promising', 'offer', 'hired'))
  end;
$$;

create function public.workflow_assert_access(p_workspace_id uuid) returns void
language plpgsql stable security definer set search_path to '' as $$
begin
  if auth.uid() is null or p_workspace_id is null
     or not public.workspace_user_has_permission(p_workspace_id, 'workflows') or not public.workspace_user_has_permission(p_workspace_id, 'applicants') then
    raise exception 'You do not have access to the workflows of this workspace.' using errcode = '42501';
  end if;
end;
$$;

-- The rules that are on, cover this job and candidate, and answer to this result. At most one, unless something went wrong.
create function public.workflow_match(p_workspace_id uuid, p_flow_id uuid, p_signal text, p_value text, p_first_application timestamptz)
returns setof public.workflows language sql stable security definer set search_path to '' as $$
  select w.* from public.workflows w
    left join public.workflow_jobs j on j.workflow_id = w.id and j.flow_id = p_flow_id
   where w.workspace_id = p_workspace_id and w.enabled and w.signal = p_signal
     and (p_signal = 'new_candidate' or p_value = any (w.signal_values))
     and (w.all_jobs or j.flow_id is not null)
     and p_first_application >= case when w.all_jobs then w.active_since else j.active_since end;
$$;

-- 3) The engine ---------------------------------------------------------------------------------------------------
create function public.workflow_run_signal(p_workspace_id uuid, p_flow_id uuid, p_email text, p_signal text, p_value text, p_applicant_id uuid default null)
returns void language plpgsql security definer set search_path to '' set lock_timeout to '5s' as $$
declare
  v_email text := lower(btrim(p_email));
  v_origin text := public.workflow_origin(p_signal);
  v_latest record;
  v_first timestamptz;
  v_count integer;
  v_rules public.workflows[];
  v_rule public.workflows;
  v_snapshot jsonb;
  v_error text;
begin
  if not exists (select 1 from public.workflows w where w.workspace_id = p_workspace_id and w.enabled and w.signal = p_signal) then return; end if;
  if not public.workspace_has_active_subscription(p_workspace_id) or public.workspace_is_frozen(p_workspace_id) then return; end if;
  begin
    -- The whole card (every application of this address to this job), locked so that a person moving it at the same moment is waited for.
    perform 1 from public.applicants a where a.flow_id = p_flow_id and lower(btrim(a.candidate_email)) = v_email order by a.id for update;
    select a.id, a.status into v_latest from public.applicants a
     where a.flow_id = p_flow_id and lower(btrim(a.candidate_email)) = v_email order by a.submitted_at desc, a.id desc limit 1;
    if not found or v_latest.status <> v_origin then return; end if;
    select min(a.submitted_at), count(*) into v_first, v_count from public.applicants a
     where a.flow_id = p_flow_id and lower(btrim(a.candidate_email)) = v_email;
    if p_signal = 'new_candidate' and v_count > 1 then return; end if;             -- a repeat application is not a new candidate
    if p_signal = 'resume_level' and v_latest.id is distinct from p_applicant_id then return; end if; -- only the latest resume counts
    select array_agg(m order by m.created_at) into v_rules from public.workflow_match(p_workspace_id, p_flow_id, p_signal, p_value, v_first) m;
    if v_rules is null then return; end if;
    v_rule := v_rules[1];
    if exists (select 1 from public.workflow_runs r where r.workflow_id = v_rule.id and r.flow_id = p_flow_id and r.candidate_email = v_email and r.state = 'moved') then return; end if;
    v_snapshot := jsonb_build_object('allJobs', v_rule.all_jobs, 'signal', v_rule.signal, 'values', to_jsonb(v_rule.signal_values), 'target', v_rule.target_status,
      'targetName', (select c.name from public.workspace_custom_stages c where 'custom:' || c.id::text = v_rule.target_status and c.workspace_id = p_workspace_id));
    if array_length(v_rules, 1) > 1 then raise exception 'rules_in_conflict'; end if;
    if not public.workflow_stage_available(p_workspace_id, v_rule.target_status) then raise exception 'stage_not_available'; end if;
    update public.applicants a set status = v_rule.target_status, board_position = null
     where a.flow_id = p_flow_id and lower(btrim(a.candidate_email)) = v_email;
    insert into public.workflow_runs (workspace_id, workflow_id, rule_snapshot, flow_id, applicant_id, candidate_email, signal_value, from_status, to_status, state)
    values (p_workspace_id, v_rule.id, v_snapshot, p_flow_id, v_latest.id, v_email, p_value, v_origin, v_rule.target_status, 'moved');
  exception when others then
    v_error := left(case when sqlerrm in ('rules_in_conflict', 'stage_not_available') then sqlerrm else sqlstate || ' ' || sqlerrm end, 300);
    if v_rule.id is null then
      raise warning 'workflow: % could not be evaluated: %', p_signal, v_error;
    else
      begin
        insert into public.workflow_runs (workspace_id, workflow_id, rule_snapshot, flow_id, applicant_id, candidate_email, signal_value, from_status, to_status, state, error)
        values (p_workspace_id, v_rule.id, coalesce(v_snapshot, '{}'::jsonb), p_flow_id, v_latest.id, v_email, p_value, v_origin, v_rule.target_status, 'failed', v_error);
      exception when others then
        raise warning 'workflow: a failed run could not be recorded: %', sqlerrm;
      end;
    end if;
  end;
end;
$$;

create function public.workflow_on_applicant() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  perform public.workflow_run_signal(new.workspace_id, new.flow_id, new.candidate_email, 'new_candidate', null, new.id);
  return null;
end;
$$;
-- The name sorts last on purpose: the other insert triggers (history, resume analysis...) run first.
create trigger applicants_workflow_new_candidate after insert on public.applicants
  for each row when (new.status = 'new') execute function public.workflow_on_applicant();

create function public.workflow_on_resume_match() returns trigger language plpgsql security definer set search_path to '' as $$
declare
  v_email text;
begin
  select a.candidate_email into v_email from public.applicants a where a.id = new.applicant_id;
  if v_email is not null then perform public.workflow_run_signal(new.workspace_id, new.flow_id, v_email, 'resume_level', new.level, new.applicant_id); end if;
  return null;
end;
$$;
-- evaluated_at: a new analysis with the same level may try again after a failed run.
create trigger resume_matches_workflow after update of state, level, evaluated_at on public.resume_matches
  for each row when (new.state = 'done' and new.level is not null
    and (old.state is distinct from new.state or old.level is distinct from new.level or old.evaluated_at is distinct from new.evaluated_at))
  execute function public.workflow_on_resume_match();

create function public.workflow_on_ai_interview() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  perform public.workflow_run_signal(new.workspace_id, new.flow_id, new.candidate_email, 'ai_impression', new.impression);
  return null;
end;
$$;
create trigger ai_interviews_workflow after update of impression on public.ai_interviews
  for each row when (new.impression is not null and new.impression is distinct from old.impression) execute function public.workflow_on_ai_interview();

create function public.workflow_on_culture_test() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  perform public.workflow_run_signal(new.workspace_id, new.flow_id, new.candidate_email, 'culture_fit', new.fit_level);
  return null;
end;
$$;
create trigger culture_tests_workflow after update of state, fit_level on public.culture_tests
  for each row when (new.state = 'completed' and new.fit_level is not null
    and (old.state is distinct from new.state or old.fit_level is distinct from new.fit_level))
  execute function public.workflow_on_culture_test();

create function public.workflow_on_candidate_interview() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  -- Correcting an old round does nothing when there is a newer one.
  if exists (select 1 from public.candidate_interviews i where i.flow_id = new.flow_id and i.candidate_email = new.candidate_email and i.created_at > new.created_at) then return null; end if;
  perform public.workflow_run_signal(new.workspace_id, new.flow_id, new.candidate_email, 'human_impression', new.result_impression);
  return null;
end;
$$;
create trigger candidate_interviews_workflow after update of result_at, result_impression on public.candidate_interviews
  for each row when (new.result_at is not null and new.result_impression is not null
    and (old.result_at is null or old.result_impression is distinct from new.result_impression))
  execute function public.workflow_on_candidate_interview();

-- 4) Conflicts (section 3.4): on the same job, one candidate in one stage may have one way only ---------------------
create function public.workflow_conflicts(p_workspace_id uuid, p_workflow_id uuid, p_all_jobs boolean, p_flow_ids uuid[], p_signal text, p_values text[])
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('workflowId', o.id, 'allJobs', o.all_jobs, 'signal', o.signal, 'values', to_jsonb(o.signal_values), 'target', o.target_status,
           'reason', case when o.signal <> p_signal then 'new_candidate_and_resume' else 'same_result' end,
           'sharedAllJobs', p_all_jobs and o.all_jobs, 'sharedFlowIds', to_jsonb(o.shared), 'otherFlowIds', to_jsonb(o.jobs)) order by o.created_at), '[]'::jsonb)
  from (
    select w.*, x.jobs,
           case when p_all_jobs then x.jobs when w.all_jobs then p_flow_ids else array(select unnest(p_flow_ids) intersect select unnest(x.jobs)) end as shared
      from public.workflows w
      cross join lateral (select coalesce(array_agg(j.flow_id), '{}') as jobs from public.workflow_jobs j where j.workflow_id = w.id) x
     where w.workspace_id = p_workspace_id and w.enabled and w.id is distinct from p_workflow_id
       and ((w.signal = p_signal and (p_signal = 'new_candidate' or w.signal_values && p_values))
         or (w.signal = 'new_candidate' and p_signal = 'resume_level') or (w.signal = 'resume_level' and p_signal = 'new_candidate'))
  ) o
  where (p_all_jobs and o.all_jobs) or cardinality(o.shared) > 0;
$$;

-- 5) What the Workflows page calls --------------------------------------------------------------------------------
create function public.list_workflows(p_workspace_id uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  perform public.workflow_assert_access(p_workspace_id);
  return coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'allJobs', w.all_jobs,
      'flowIds', coalesce((select jsonb_agg(j.flow_id) from public.workflow_jobs j where j.workflow_id = w.id), '[]'::jsonb),
      'signal', w.signal, 'values', to_jsonb(w.signal_values), 'target', w.target_status, 'enabled', w.enabled, 'activeSince', w.active_since,
      'stagesAvailable', public.workflow_stage_available(p_workspace_id, w.target_status) and public.workflow_stage_available(p_workspace_id, public.workflow_origin(w.signal)),
      'createdAt', w.created_at, 'updatedAt', w.updated_at) order by w.created_at, w.id)
    from public.workflows w where w.workspace_id = p_workspace_id), '[]'::jsonb);
end;
$$;

-- Creates (p_workflow_id null) or changes a rule. With p_enabled, a conflict saves nothing and comes back in "conflicts"; p_disable_ids are the
-- conflicting rules the person agreed to turn off.
create function public.save_workflow(p_workspace_id uuid, p_workflow_id uuid, p_all_jobs boolean, p_flow_ids uuid[], p_signal text, p_values text[], p_target text,
  p_enabled boolean, p_disable_ids uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_all boolean := coalesce(p_all_jobs, false);
  v_enabled boolean := coalesce(p_enabled, false);
  v_flows uuid[] := case when coalesce(p_all_jobs, false) then '{}'::uuid[] else array(select distinct x from unnest(p_flow_ids) x where x is not null) end;
  v_values text[] := case when p_signal = 'new_candidate' then '{}'::text[] else array(select distinct x from unnest(p_values) x where x is not null order by x) end;
  v_old public.workflows;
  v_restart boolean;
  v_conflicts jsonb;
  v_id uuid;
begin
  perform public.workflow_assert_access(p_workspace_id);
  if not public.workspace_has_active_subscription(p_workspace_id) then
    raise exception 'An active plan is needed to save workflows.' using errcode = '42501';
  end if;
  perform 1 from public.workspaces w where w.id = p_workspace_id for update; -- one change at a time: two people cannot create a conflict together
  if p_workflow_id is not null then
    select * into v_old from public.workflows w where w.id = p_workflow_id and w.workspace_id = p_workspace_id for update;
    if not found then raise exception 'This workflow no longer exists.' using errcode = 'P0002'; end if;
  elsif (select count(*) from public.workflows w where w.workspace_id = p_workspace_id) >= 50 then
    raise exception 'A workspace can have up to 50 workflows.' using errcode = '23514';
  end if;
  if not v_all and cardinality(v_flows) = 0 then raise exception 'Choose at least one job.' using errcode = '22023'; end if;
  if (select count(*) from public.application_flows f where f.workspace_id = p_workspace_id and f.id = any (v_flows)) <> cardinality(v_flows) then
    raise exception 'Choose jobs of this workspace.' using errcode = '22023';
  end if;
  if p_target = 'failed' and not (p_signal = 'human_impression' and v_values = array['negative']) then
    raise exception 'Only a negative impression in an interview with your team can move candidates to Failed.' using errcode = '22023';
  end if;
  if v_enabled and not (public.workflow_stage_available(p_workspace_id, p_target) and public.workflow_stage_available(p_workspace_id, public.workflow_origin(p_signal))) then
    raise exception 'A column of this workflow is not on the board. Turn the column on first.' using errcode = '22023';
  end if;
  if v_enabled then
    update public.workflows w set enabled = false, active_since = null, updated_by = auth.uid()
     where w.workspace_id = p_workspace_id and w.id = any (coalesce(p_disable_ids, '{}')) and w.id is distinct from p_workflow_id and w.enabled
       and w.id in (select (c ->> 'workflowId')::uuid from jsonb_array_elements(public.workflow_conflicts(p_workspace_id, p_workflow_id, v_all, v_flows, p_signal, v_values)) c)
       -- nothing is turned off unless that settles every conflict
       and not exists (select 1 from jsonb_array_elements(public.workflow_conflicts(p_workspace_id, p_workflow_id, v_all, v_flows, p_signal, v_values)) c
                        where not ((c ->> 'workflowId')::uuid = any (coalesce(p_disable_ids, '{}'))));
    v_conflicts := public.workflow_conflicts(p_workspace_id, p_workflow_id, v_all, v_flows, p_signal, v_values);
    if jsonb_array_length(v_conflicts) > 0 then return jsonb_build_object('saved', false, 'conflicts', v_conflicts); end if;
  end if;

  -- What makes a rule start again: only candidates who apply from now on count (section 3.3).
  v_restart := v_old.id is null or not v_old.enabled or v_old.signal <> p_signal or v_old.signal_values <> v_values or v_old.target_status <> p_target or v_old.all_jobs <> v_all;
  if v_old.id is null then
    insert into public.workflows (workspace_id, all_jobs, signal, signal_values, target_status, enabled, active_since, created_by, updated_by)
    values (p_workspace_id, v_all, p_signal, v_values, p_target, v_enabled, case when v_enabled then now() end, auth.uid(), auth.uid())
    returning id into v_id;
  else
    v_id := v_old.id;
    update public.workflows w set all_jobs = v_all, signal = p_signal, signal_values = v_values, target_status = p_target, enabled = v_enabled,
      active_since = case when not v_enabled then null when v_restart then now() else v_old.active_since end, updated_by = auth.uid()
     where w.id = v_id;
  end if;
  delete from public.workflow_jobs j where j.workflow_id = v_id and not (j.flow_id = any (v_flows));
  insert into public.workflow_jobs as j (workflow_id, flow_id, active_since)
  select v_id, x, case when v_enabled then now() end from unnest(v_flows) x
  on conflict (workflow_id, flow_id) do update set active_since = case when not v_enabled then null when v_restart then now() else j.active_since end;
  return jsonb_build_object('saved', true, 'id', v_id, 'conflicts', '[]'::jsonb);
end;
$$;

-- Turning a rule off, and deleting it, works without a plan too: nobody should be stuck with a rule they do not want.
create function public.set_workflow_enabled(p_workspace_id uuid, p_workflow_id uuid, p_enabled boolean, p_disable_ids uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v public.workflows;
begin
  perform public.workflow_assert_access(p_workspace_id);
  perform 1 from public.workspaces w where w.id = p_workspace_id for update;
  select * into v from public.workflows w where w.id = p_workflow_id and w.workspace_id = p_workspace_id for update;
  if not found then raise exception 'This workflow no longer exists.' using errcode = 'P0002'; end if;
  if v.enabled = coalesce(p_enabled, false) then return jsonb_build_object('saved', true, 'id', v.id, 'conflicts', '[]'::jsonb); end if;
  if not coalesce(p_enabled, false) then
    update public.workflows w set enabled = false, active_since = null, updated_by = auth.uid() where w.id = v.id;
    return jsonb_build_object('saved', true, 'id', v.id, 'conflicts', '[]'::jsonb);
  end if;
  return public.save_workflow(p_workspace_id, v.id, v.all_jobs, array(select j.flow_id from public.workflow_jobs j where j.workflow_id = v.id), v.signal, v.signal_values, v.target_status, true, p_disable_ids);
end;
$$;

create function public.delete_workflow(p_workspace_id uuid, p_workflow_id uuid) returns boolean
language plpgsql security definer set search_path to '' as $$
begin
  perform public.workflow_assert_access(p_workspace_id);
  delete from public.workflows w where w.id = p_workflow_id and w.workspace_id = p_workspace_id;
  return found;
end;
$$;

-- The lists the editor and the filters need. Only titles, names and what a job still lacks: the Jobs permission is not needed to read them.
create function public.get_workflow_options(p_workspace_id uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  perform public.workflow_assert_access(p_workspace_id);
  return jsonb_build_object(
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'title', f.job_title, 'companyId', f.company_id, 'companyName', f.company_name, 'status', f.publication_status,
        'hasQuestions', jsonb_typeof(f.interview_questions) = 'array' and f.interview_questions <> '[]'::jsonb, 'hasLanguage', f.interview_language is not null,
        'hasCulture', exists (select 1 from public.culture_profiles c where c.company_id = f.company_id)) order by lower(f.job_title), lower(f.company_name), f.id)
      from public.application_flows f where f.workspace_id = p_workspace_id), '[]'::jsonb),
    'companies', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by lower(c.name), c.id) from public.workspace_companies c where c.workspace_id = p_workspace_id), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('userId', o.user_id, 'email', o.email, 'firstName', o.first_name, 'lastName', o.last_name) order by o.is_owner desc, o.email)
      from public.list_team_overview(p_workspace_id) o), '[]'::jsonb));
end;
$$;

create function public.get_workflow_runs(p_workspace_id uuid, p_flow_id uuid default null, p_responsible uuid default null, p_company_id uuid default null, p_search text default null,
  p_workflow_id uuid default null, p_before timestamptz default null, p_before_id uuid default null, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_search text := nullif(lower(btrim(left(coalesce(p_search, ''), 120))), '');
  v_rows jsonb;
begin
  perform public.workflow_assert_access(p_workspace_id);
  select coalesce(jsonb_agg(x.item order by x.created_at desc, x.id desc), '[]'::jsonb) into v_rows from (
    select r.created_at, r.id, jsonb_build_object('id', r.id, 'workflowId', r.workflow_id, 'rule', r.rule_snapshot, 'flowId', r.flow_id, 'jobTitle', f.job_title, 'companyName', f.company_name,
        'applicantId', r.applicant_id, 'candidateName', a.candidate_name, 'candidateEmail', r.candidate_email, 'value', r.signal_value, 'from', r.from_status, 'to', r.to_status,
        'state', r.state, 'error', r.error, 'at', r.created_at) as item
      from public.workflow_runs r
      join public.application_flows f on f.id = r.flow_id
      join public.applicants a on a.id = r.applicant_id
     where r.workspace_id = p_workspace_id
       and (p_flow_id is null or r.flow_id = p_flow_id)
       and (p_company_id is null or f.company_id = p_company_id)
       and (p_responsible is null or cardinality(f.responsible_user_ids) = 0 or p_responsible = any (f.responsible_user_ids)) -- nobody chosen = everyone
       and (p_workflow_id is null or r.workflow_id = p_workflow_id)
       and (v_search is null or strpos(lower(a.candidate_name), v_search) > 0 or strpos(r.candidate_email, v_search) > 0)
       and (p_before is null or (r.created_at, r.id) < (p_before, coalesce(p_before_id, '00000000-0000-0000-0000-000000000000'::uuid)))
     order by r.created_at desc, r.id desc limit v_limit + 1) x;
  return jsonb_build_object('items', case when jsonb_array_length(v_rows) > v_limit then v_rows - v_limit else v_rows end, 'more', jsonb_array_length(v_rows) > v_limit);
end;
$$;

-- 6) What people who only work with candidates may see: the consequences, not the rules (owner decision) --------------
-- Will a negative impression in this interview send the candidate to Failed? Asked by the "Finalize interview" window.
create function public.workflow_fails_candidate(p_interview_id uuid) returns boolean
language plpgsql stable security definer set search_path to '' as $$
declare
  v public.candidate_interviews;
  v_status text;
  v_first timestamptz;
begin
  select * into v from public.candidate_interviews i where i.id = p_interview_id;
  if auth.uid() is null or v.id is null or not public.workspace_user_has_permission(v.workspace_id, 'applicants') then
    raise exception 'You do not have access to applicants in this workspace.' using errcode = '42501';
  end if;
  if not public.workspace_has_active_subscription(v.workspace_id)
     or exists (select 1 from public.candidate_interviews i where i.flow_id = v.flow_id and i.candidate_email = v.candidate_email and i.created_at > v.created_at) then return false; end if;
  select (array_agg(a.status order by a.submitted_at desc, a.id desc))[1], min(a.submitted_at) into v_status, v_first
    from public.applicants a where a.flow_id = v.flow_id and lower(btrim(a.candidate_email)) = v.candidate_email;
  return coalesce(v_status = 'interview', false) and exists (
    select 1 from public.workflow_match(v.workspace_id, v.flow_id, 'human_impression', 'negative', v_first) m
     where m.target_status = 'failed'
       and not exists (select 1 from public.workflow_runs r where r.workflow_id = m.id and r.flow_id = v.flow_id and r.candidate_email = v.candidate_email and r.state = 'moved'));
end;
$$;

-- The moves rules made with one candidate, for the history and the data export.
create function public.get_candidate_workflow_moves(p_applicant_id uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  v public.applicants;
begin
  select * into v from public.applicants a where a.id = p_applicant_id;
  if auth.uid() is null or v.id is null or not public.workspace_user_has_permission(v.workspace_id, 'applicants') then
    raise exception 'You do not have access to applicants in this workspace.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', r.created_at, 'from', r.from_status, 'to', r.to_status, 'rule', r.rule_snapshot, 'value', r.signal_value) order by r.created_at)
    from public.workflow_runs r where r.flow_id = v.flow_id and r.candidate_email = lower(btrim(v.candidate_email)) and r.state = 'moved'), '[]'::jsonb);
end;
$$;

-- 7) A column used by a rule that is on cannot be deleted or turned off (section 7.3) ---------------------------------
create function public.workflow_uses_stage(p_workspace_id uuid, p_status text) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.workflows w where w.workspace_id = p_workspace_id and w.enabled and p_status in (w.target_status, public.workflow_origin(w.signal)));
$$;

create function pg_temp.wf_patch(p_text text, p_find text, p_put text) returns text language plpgsql as $$
begin
  if (length(p_text) - length(replace(p_text, p_find, ''))) / length(p_find) <> 1 then raise exception 'workflows migration: expected once: %', p_find; end if;
  return replace(p_text, p_find, p_put);
end;
$$;
do $migration$
declare
  d text;
  v_refuse constant text := 'raise exception ''A workflow that is on uses this column. Change or turn off the workflow first.'' using errcode = ''23503''; end if;';
begin
  d := pg_get_functiondef('public.delete_custom_stage(uuid, uuid)'::regprocedure);
  d := pg_temp.wf_patch(d, 'perform 1 from public.workspace_custom_stages s where s.id = p_stage_id',
    'perform 1 from public.workspaces w where w.id = p_workspace_id for update; -- same lock as save_workflow' || chr(10) || '  perform 1 from public.workspace_custom_stages s where s.id = p_stage_id');
  execute pg_temp.wf_patch(d, 'delete from public.workspace_custom_stages where',
    'if public.workflow_uses_stage(p_workspace_id, v_key) then ' || v_refuse || chr(10) || '  delete from public.workspace_custom_stages where');
  d := pg_get_functiondef('public.save_board_settings(uuid, jsonb, jsonb)'::regprocedure);
  execute pg_temp.wf_patch(d, 'v_enabled := v_enabled || jsonb_build_object(v_key, v_value);',
    'if v_value = ''false''::jsonb and v_existing -> v_key is distinct from ''false''::jsonb and public.workflow_uses_stage(p_workspace_id, v_key) then ' || v_refuse || chr(10)
    || '    v_enabled := v_enabled || jsonb_build_object(v_key, v_value);');
end;
$migration$;

-- 8) Who may call what --------------------------------------------------------------------------------------------
revoke all on function public.workflow_origin(text), public.workflow_stage_available(uuid, text), public.workflow_assert_access(uuid), public.workflow_match(uuid, uuid, text, text, timestamptz),
  public.workflow_run_signal(uuid, uuid, text, text, text, uuid), public.workflow_conflicts(uuid, uuid, boolean, uuid[], text, text[]), public.workflow_uses_stage(uuid, text),
  public.workflow_on_applicant(), public.workflow_on_resume_match(), public.workflow_on_ai_interview(), public.workflow_on_culture_test(), public.workflow_on_candidate_interview(),
  public.list_workflows(uuid), public.save_workflow(uuid, uuid, boolean, uuid[], text, text[], text, boolean, uuid[]), public.set_workflow_enabled(uuid, uuid, boolean, uuid[]),
  public.delete_workflow(uuid, uuid), public.get_workflow_options(uuid), public.get_workflow_runs(uuid, uuid, uuid, uuid, text, uuid, timestamptz, uuid, integer),
  public.workflow_fails_candidate(uuid), public.get_candidate_workflow_moves(uuid) from public, anon, authenticated;
grant execute on function public.workflow_origin(text), public.workflow_stage_available(uuid, text), public.workflow_assert_access(uuid), public.workflow_match(uuid, uuid, text, text, timestamptz),
  public.workflow_run_signal(uuid, uuid, text, text, text, uuid), public.workflow_conflicts(uuid, uuid, boolean, uuid[], text, text[]), public.workflow_uses_stage(uuid, text) to service_role;
grant execute on function public.list_workflows(uuid), public.save_workflow(uuid, uuid, boolean, uuid[], text, text[], text, boolean, uuid[]), public.set_workflow_enabled(uuid, uuid, boolean, uuid[]),
  public.delete_workflow(uuid, uuid), public.get_workflow_options(uuid), public.get_workflow_runs(uuid, uuid, uuid, uuid, text, uuid, timestamptz, uuid, integer),
  public.workflow_fails_candidate(uuid), public.get_candidate_workflow_moves(uuid) to authenticated, service_role;
drop function pg_temp.wf_patch(text, text, text);
