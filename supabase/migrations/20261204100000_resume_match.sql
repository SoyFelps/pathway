-- Resume match (plano-avaliacao-curriculo.md, owner decisions 2026-12-03): the AI compares each new candidate's resume with the job's REQUIREMENTS (each with a
-- weight in %, all weights adding up to 100) and the job DESCRIPTION (one more weighted line, "fit with the job description"), and the team sees only a level:
-- high, medium, low, or "could not be evaluated". Never an approval or a rejection, never a number on the screen.
--
--  * application_flows.resume_requirements: [{kind:'requirement', text, weight} | {kind:'description', weight}], at most 20 requirements and one description line,
--    whole weights from 1 to 100 that add up to exactly 100 (or an empty list). application_flows.resume_weights_manual: the recruiter changed a weight by hand
--    (the screen then stops sharing the weights equally). Both are live (no republish needed) and do not count as unpublished changes.
--  * resume_matches: one row per application. An application that does not arrive in Failed gets a 'pending' row (a trigger); the edge function `resume-match`,
--    woken every 10 seconds by `resume-match-tick`, evaluates it and writes the level and the reasons. "Redo" calls the same function with the person's session.
--    The browser reads the state, level and reasons of the candidates it may review; the internal score is never granted to it.
--  * resume_match_criteria: the main points the AI took from the published description of a job, ONCE per description (hash), so every candidate of the job
--    is measured against the same list.
--  * AI credits: a new switch `resume_match_enabled` (My Plan), `canUse.resumeMatch` / `blockedBy.resumeMatch` in ai_credit_status, ledger features
--    `resume_match` and `resume_match_criteria`, and the usage history shows them as "resume match" with the job and the candidate.
--  * Worker address: candidate_interview_settings key `resume_match_worker_url` (set per project; empty = nothing runs).
--
-- To undo: select cron.unschedule('resume-match-tick'); drop trigger applicants_resume_match on public.applicants; drop table public.resume_matches;
--   drop table public.resume_match_criteria; drop function public.resume_match_on_applicant(), public.resume_match_kick(), public.resume_match_work_pending();
--   alter table public.application_flows drop column resume_requirements, drop column resume_weights_manual; drop function public.resume_requirements_valid(jsonb);
--   alter table public.workspace_ai_settings drop column resume_match_enabled; restore ai_credit_status and set_ai_settings from 20261202130000_ai_extra_off_state.sql,
--   get_ai_usage_history from 20261202160000_ai_usage_extra.sql, ai_usage_job_title_of and ai_usage_fill_job_title from 20261130220000_ai_usage_job_title.sql,
--   set_flow_updated_at from 20261104210000_interview_language.sql, and the old feature check of ai_usage_events (after deleting its resume rows);
--   delete from public.candidate_interview_settings where key = 'resume_match_worker_url'.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Requirements and weights of a job
create or replace function public.resume_requirements_valid(p jsonb)
returns boolean
language plpgsql
immutable
set search_path to ''
as $function$
declare
  v_item jsonb;
  v_weight numeric;
  v_sum numeric := 0;
  v_requirements int := 0;
  v_descriptions int := 0;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return false; end if;
  for v_item in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'weight') is distinct from 'number' then return false; end if;
    v_weight := (v_item ->> 'weight')::numeric;
    if v_weight <> trunc(v_weight) or v_weight < 1 or v_weight > 100 then return false; end if;
    v_sum := v_sum + v_weight;
    if v_item ->> 'kind' = 'requirement' then
      if jsonb_typeof(v_item -> 'text') is distinct from 'string' or char_length(btrim(v_item ->> 'text')) not between 1 and 80 then return false; end if;
      v_requirements := v_requirements + 1;
    elsif v_item ->> 'kind' = 'description' then
      if v_item ? 'text' then return false; end if;
      v_descriptions := v_descriptions + 1;
    else
      return false;
    end if;
  end loop;
  if v_requirements > 20 or v_descriptions > 1 then return false; end if;
  return jsonb_array_length(p) = 0 or v_sum = 100;
end;
$function$;
revoke all on function public.resume_requirements_valid(jsonb) from public, anon;
grant execute on function public.resume_requirements_valid(jsonb) to authenticated, service_role;

alter table public.application_flows
  add column if not exists resume_requirements jsonb not null default '[]'::jsonb,
  add column if not exists resume_weights_manual boolean not null default false;
alter table public.application_flows
  add constraint application_flows_resume_requirements_check check (public.resume_requirements_valid(resume_requirements));
comment on column public.application_flows.resume_requirements is 'Requirements used to evaluate resumes, with weights in % that add up to 100 (plus an optional weighted line for the job description).';
comment on column public.application_flows.resume_weights_manual is 'The recruiter changed a weight by hand: adding or removing a requirement no longer shares the weights equally.';

-- Same as the live definition, plus: a change of the requirements or their weights alone leaves updated_at alone (they are live, like interview_questions).

create or replace function public.set_flow_updated_at()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if (to_jsonb(new) - 'responsible_user_ids' - 'interview_questions' - 'interview_language' - 'interview_language_manual' - 'resume_requirements' - 'resume_weights_manual' - 'updated_at' - 'flow_data') = (to_jsonb(old) - 'responsible_user_ids' - 'interview_questions' - 'interview_language' - 'interview_language_manual' - 'resume_requirements' - 'resume_weights_manual' - 'updated_at' - 'flow_data')
     and (new.flow_data - 'nodes' - 'updatedAt') = (old.flow_data - 'nodes' - 'updatedAt')
     and (select coalesce(jsonb_agg(case when jsonb_typeof(n) = 'object' then n - 'x' - 'y' else n end order by ord), '[]'::jsonb)
          from jsonb_array_elements(case when jsonb_typeof(new.flow_data -> 'nodes') = 'array' then new.flow_data -> 'nodes' else '[]'::jsonb end) with ordinality as t(n, ord))
       = (select coalesce(jsonb_agg(case when jsonb_typeof(n) = 'object' then n - 'x' - 'y' else n end order by ord), '[]'::jsonb)
          from jsonb_array_elements(case when jsonb_typeof(old.flow_data -> 'nodes') = 'array' then old.flow_data -> 'nodes' else '[]'::jsonb end) with ordinality as t(n, ord))
  then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$function$;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. The points taken from a job description (once per description text)
create table public.resume_match_criteria (
  flow_id uuid primary key references public.application_flows (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  source_hash text not null check (char_length(source_hash) between 1 and 128),
  points jsonb not null default '[]'::jsonb check (jsonb_typeof(points) = 'array' and jsonb_array_length(points) <= 8),
  language text check (language is null or language in ('en', 'pt', 'es')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index resume_match_criteria_workspace_idx on public.resume_match_criteria (workspace_id);
create trigger resume_match_criteria_set_updated_at before update on public.resume_match_criteria for each row execute function public.set_updated_at();
alter table public.resume_match_criteria enable row level security;
revoke all on public.resume_match_criteria from public, anon, authenticated;
grant select (flow_id, workspace_id, points, language, updated_at) on public.resume_match_criteria to authenticated;
grant all on public.resume_match_criteria to service_role;
create policy "job editors and applicant reviewers can read resume match criteria" on public.resume_match_criteria
  for select to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'flows') or public.workspace_user_has_permission(workspace_id, 'applicants'));
comment on table public.resume_match_criteria is 'Main points the AI took from the published description of a job, used for every resume match of that job. Written by the resume-match function only.';

-- ---------------------------------------------------------------------------------------------------------------
-- 3. One resume match per application
create table public.resume_matches (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  flow_id uuid not null references public.application_flows (id) on delete cascade,
  applicant_id uuid not null unique references public.applicants (id) on delete cascade,
  state text not null default 'pending' check (state in ('pending', 'done', 'skipped')),
  skip_reason text check (skip_reason is null or skip_reason in ('no_criteria', 'ai_disabled', 'no_credits', 'no_plan', 'unsupported_file', 'unreadable_file', 'failed')),
  level text check (level is null or level in ('high', 'medium', 'low')),
  score smallint check (score is null or score between 0 and 100),
  result jsonb check (result is null or jsonb_typeof(result) = 'object'),
  language text check (language is null or language in ('en', 'pt', 'es')),
  requested_by uuid references auth.users (id) on delete set null,
  run_id uuid,
  attempts int not null default 0,
  next_at timestamptz not null default now(),
  lease_until timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 200),
  evaluated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((state = 'done') = (level is not null)),
  check ((state = 'skipped') = (skip_reason is not null))
);
create index resume_matches_workspace_idx on public.resume_matches (workspace_id);
create index resume_matches_flow_idx on public.resume_matches (flow_id);
create index resume_matches_due_idx on public.resume_matches (next_at) where state = 'pending';
create trigger resume_matches_set_updated_at before update on public.resume_matches for each row execute function public.set_updated_at();
alter table public.resume_matches enable row level security;
revoke all on public.resume_matches from public, anon, authenticated;
-- The browser reads the level and the reasons, never the internal score or the worker columns.
grant select (id, workspace_id, flow_id, applicant_id, state, skip_reason, level, result, language, requested_by, evaluated_at, created_at, updated_at)
  on public.resume_matches to authenticated;
grant all on public.resume_matches to service_role;
create policy "applicant reviewers can read resume matches" on public.resume_matches
  for select to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'applicants'));
comment on table public.resume_matches is 'AI resume match of each application (level and reasons; never a decision). Written by the resume-match function only. Browser: read only.';

-- An application that does not arrive in Failed is evaluated: a new candidate in New, and a repeat application that inherited any stage but Failed
-- (owner decisions 2026-12-03). Moving a candidate later never evaluates by itself; "Redo" does.
create or replace function public.resume_match_on_applicant()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if new.status is distinct from 'failed' then
    insert into public.resume_matches (workspace_id, flow_id, applicant_id, state, next_at)
    values (new.workspace_id, new.flow_id, new.id, 'pending', now())
    on conflict (applicant_id) do nothing;
  end if;
  return null;
end;
$function$;
revoke all on function public.resume_match_on_applicant() from public, anon, authenticated;

create trigger applicants_resume_match
after insert on public.applicants
for each row execute function public.resume_match_on_applicant();

-- ---------------------------------------------------------------------------------------------------------------
-- 4. AI credits: the owner's switch, the status, the ledger
alter table public.workspace_ai_settings add column if not exists resume_match_enabled boolean not null default true;

alter table public.ai_usage_events drop constraint if exists ai_usage_events_feature_check;
alter table public.ai_usage_events add constraint ai_usage_events_feature_check
  check (feature in ('question', 'interview', 'interview_reevaluate', 'meeting_transcript', 'meeting_minutes', 'resume_match', 'resume_match_criteria'));

-- Same as the live definition, plus the resume match switch, canUse.resumeMatch and blockedBy.resumeMatch (needs credits left, like writing questions).

create or replace function public.ai_credit_status(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_period public.workspace_ai_periods;
  v_cfg public.ai_extra_config;
  v_ai boolean := true;
  v_questions boolean := true;
  v_interviews boolean := true;
  v_meetings boolean := true;
  v_resume boolean := true;
  v_ov boolean := false;
  v_cap numeric;
  v_nocap boolean := false;
  v_disabled_at timestamptz;
  v_cost numeric;
  v_used bigint;
  v_left bigint;
  v_reserved bigint;
  v_free bigint;
  v_est_interview bigint;
  v_est_meeting bigint;
  v_switches jsonb;
  v_can_q boolean;
  v_can_i boolean;
  v_can_m boolean;
  v_can_r boolean;
  v_cpc numeric;
  v_paused boolean;
  v_extra_used bigint;
  v_allow bigint;
  v_left_eff bigint;
  v_free_eff bigint;
  v_block text;
  v_paid bigint;
  v_owed bigint;
  v_extra jsonb;
begin
  select s.ai_enabled, s.questions_enabled, s.interviews_enabled, s.meetings_enabled, s.resume_match_enabled, s.overage_enabled, s.overage_cap_usd, s.overage_no_cap, s.overage_disabled_at
    into v_ai, v_questions, v_interviews, v_meetings, v_resume, v_ov, v_cap, v_nocap, v_disabled_at
    from public.workspace_ai_settings s where s.workspace_id = p_workspace_id;
  if not found then
    v_ai := true; v_questions := true; v_interviews := true; v_meetings := true; v_resume := true; v_ov := false; v_cap := null; v_nocap := false; v_disabled_at := null;
  end if;
  v_switches := jsonb_build_object('aiEnabled', v_ai, 'questionsEnabled', v_questions, 'interviewsEnabled', v_interviews, 'meetingsEnabled', v_meetings, 'resumeMatchEnabled', v_resume);
  v_period := public.ai_ensure_period(p_workspace_id);
  if v_period.period_start is null then
    return jsonb_build_object('hasCredits', false, 'limit', 0, 'used', 0, 'remaining', 0, 'reserved', 0, 'reservedPercent', 0, 'free', 0, 'percent', 0, 'settings', v_switches,
      'extra', jsonb_build_object('enabled', false, 'paused', false, 'block', null),
      'canUse', jsonb_build_object('questions', false, 'interviews', false, 'meetings', false, 'resumeMatch', false),
      'blockedBy', jsonb_build_object('questions', 'no_credits', 'interviews', 'no_credits', 'meetings', 'no_credits', 'resumeMatch', 'no_credits'));
  end if;
  select * into v_cfg from public.ai_extra_config c where c.id;
  select coalesce(sum(e.cost_nano_usd), 0) into v_cost from public.ai_usage_events e
   where e.workspace_id = p_workspace_id and e.period_start = v_period.period_start;
  v_used := floor(v_cost / v_period.credit_nano_usd);
  v_cpc := 1000000.0 / v_period.extra_cents_per_million;
  v_extra_used := greatest(v_used - v_period.credit_limit, 0);
  v_paused := exists (select 1 from public.ai_extra_charges c where c.workspace_id = p_workspace_id and c.status = 'failed');
  v_allow := case when not v_ov or v_paused then 0 when v_nocap then 9000000000000000 else floor(coalesce(v_cap, 0) * 100 * v_cpc) end;
  v_left := greatest(v_period.credit_limit - v_used, 0);
  v_left_eff := greatest(v_period.credit_limit + v_allow - v_used, 0);
  v_reserved := ceil(public.ai_reserved_nano_usd(p_workspace_id)::numeric / v_period.credit_nano_usd);
  v_free := greatest(v_left - v_reserved, 0);
  v_free_eff := greatest(v_left_eff - v_reserved, 0);
  v_est_interview := ceil(coalesce(public.ai_reserve_estimate_nano_usd('interview'), 0)::numeric / v_period.credit_nano_usd);
  v_est_meeting := ceil(coalesce(public.ai_reserve_estimate_nano_usd('meeting'), 0)::numeric / v_period.credit_nano_usd);
  v_can_q := v_ai and v_questions and v_free_eff > 0;
  v_can_i := v_ai and v_interviews and v_free_eff >= v_est_interview;
  v_can_m := v_ai and v_meetings and v_free_eff >= v_est_meeting;
  v_can_r := v_ai and v_resume and v_free_eff > 0;
  v_block := case when not v_ov then null
                  when v_used < v_period.credit_limit then null
                  when v_paused then 'paused'
                  when not v_nocap and v_used >= v_period.credit_limit + v_allow then 'cap'
                  else null end;
  select coalesce(sum(c.amount_cents) filter (where c.status = 'paid'), 0), coalesce(sum(c.amount_cents) filter (where c.status in ('pending', 'failed')), 0)
    into v_paid, v_owed from public.ai_extra_charges c where c.workspace_id = p_workspace_id and c.period_start = v_period.period_start;
  v_extra := jsonb_build_object(
    'enabled', v_ov, 'noCap', v_nocap, 'capUsd', v_cap,
    'capCredits', case when v_nocap or v_cap is null then null else floor(v_cap * 100 * v_cpc) end,
    'usedCredits', v_extra_used, 'usedCents', floor(v_extra_used / v_cpc),
    'reservedCredits', greatest(v_reserved - v_left, 0), 'disabledAt', case when v_ov then null else v_disabled_at end,
    'chargedCents', v_paid, 'owedCents', v_owed,
    'pricePerMillionCents', v_period.extra_cents_per_million, 'stepCents', v_cfg.step_cents, 'minCents', v_cfg.min_cents,
    'paused', v_paused, 'block', v_block);
  return jsonb_build_object(
    'hasCredits', true, 'plan', v_period.plan, 'limit', v_period.credit_limit, 'used', v_used, 'remaining', v_left,
    'reserved', least(v_reserved, v_left), 'free', v_free,
    'percent', least(100, floor(v_used * 100.0 / v_period.credit_limit)),
    'reservedPercent', least(100 - least(100, floor(v_used * 100.0 / v_period.credit_limit)), ceil(least(v_reserved, v_left) * 100.0 / v_period.credit_limit)),
    'periodStart', v_period.period_start, 'periodEnd', v_period.period_end, 'settings', v_switches, 'extra', v_extra,
    'canUse', jsonb_build_object('questions', v_can_q, 'interviews', v_can_i, 'meetings', v_can_m, 'resumeMatch', v_can_r),
    'blockedBy', jsonb_build_object(
      'questions', case when v_can_q then null when not (v_ai and v_questions) then 'ai_disabled' when v_left_eff <= 0 then 'no_credits' else 'credits_reserved' end,
      'interviews', case when v_can_i then null when not (v_ai and v_interviews) then 'ai_disabled' when v_left_eff < v_est_interview then 'no_credits' else 'credits_reserved' end,
      'meetings', case when v_can_m then null when not (v_ai and v_meetings) then 'ai_disabled' when v_left_eff < v_est_meeting then 'no_credits' else 'credits_reserved' end,
      'resumeMatch', case when v_can_r then null when not (v_ai and v_resume) then 'ai_disabled' when v_left_eff <= 0 then 'no_credits' else 'credits_reserved' end)
  );
end;
$function$;
revoke all on function public.ai_credit_status(uuid) from public, anon, authenticated;
grant execute on function public.ai_credit_status(uuid) to service_role;

-- Same as the live definition, plus resumeMatchEnabled.

create or replace function public.set_ai_settings(p_workspace_id uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_row public.workspace_ai_settings;
  v_enable boolean;
  v_nocap boolean;
  v_cap numeric;
  v_used_cents numeric;
begin
  if auth.uid() is null or not exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = auth.uid()) then
    raise exception 'Only the owner of the workspace can change the AI settings.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_patch) is distinct from 'object' then
    raise exception 'Send the settings as an object.' using errcode = '22023';
  end if;
  insert into public.workspace_ai_settings (workspace_id) values (p_workspace_id) on conflict (workspace_id) do nothing;
  select * into v_row from public.workspace_ai_settings s where s.workspace_id = p_workspace_id for update;

  v_enable := case when jsonb_typeof(p_patch -> 'overageEnabled') = 'boolean' then (p_patch ->> 'overageEnabled')::boolean else v_row.overage_enabled end;
  v_nocap := case when jsonb_typeof(p_patch -> 'overageNoCap') = 'boolean' then (p_patch ->> 'overageNoCap')::boolean else v_row.overage_no_cap end;
  v_cap := v_row.overage_cap_usd;
  if p_patch ? 'overageCapUsd' then
    if jsonb_typeof(p_patch -> 'overageCapUsd') = 'null' then
      v_cap := null;
    elsif jsonb_typeof(p_patch -> 'overageCapUsd') = 'number' then
      v_cap := round((p_patch ->> 'overageCapUsd')::numeric, 2);
    else
      raise exception 'The monthly limit must be a number of dollars.' using errcode = '22023';
    end if;
  end if;
  if v_nocap then v_cap := null; end if;
  if v_cap is not null and (v_cap < 1 or v_cap > 100000) then
    raise exception 'The monthly limit must be between US$ 1 and US$ 100,000.' using errcode = '22023';
  end if;
  if v_enable then
    if not v_nocap and v_cap is null then
      raise exception 'Choose a monthly spending limit, or choose no limit.' using errcode = '22023';
    end if;
    if not public.workspace_user_has_active_subscription(p_workspace_id) then
      raise exception 'Pay as you go needs an active paid plan.' using errcode = '22023';
    end if;
    if v_cap is not null then
      v_used_cents := coalesce((public.ai_credit_status(p_workspace_id) #>> '{extra,usedCents}')::numeric, 0);
      if v_cap * 100 < v_used_cents then
        raise exception 'The limit cannot be lower than the extra usage already in this period.' using errcode = '22023';
      end if;
    end if;
  end if;

  update public.workspace_ai_settings s set
    ai_enabled = case when jsonb_typeof(p_patch -> 'aiEnabled') = 'boolean' then (p_patch ->> 'aiEnabled')::boolean else s.ai_enabled end,
    questions_enabled = case when jsonb_typeof(p_patch -> 'questionsEnabled') = 'boolean' then (p_patch ->> 'questionsEnabled')::boolean else s.questions_enabled end,
    interviews_enabled = case when jsonb_typeof(p_patch -> 'interviewsEnabled') = 'boolean' then (p_patch ->> 'interviewsEnabled')::boolean else s.interviews_enabled end,
    meetings_enabled = case when jsonb_typeof(p_patch -> 'meetingsEnabled') = 'boolean' then (p_patch ->> 'meetingsEnabled')::boolean else s.meetings_enabled end,
    resume_match_enabled = case when jsonb_typeof(p_patch -> 'resumeMatchEnabled') = 'boolean' then (p_patch ->> 'resumeMatchEnabled')::boolean else s.resume_match_enabled end,
    overage_enabled = v_enable, overage_no_cap = v_nocap, overage_cap_usd = v_cap,
    overage_disabled_at = case when v_enable then null when s.overage_enabled then now() else s.overage_disabled_at end,
    updated_at = now(), updated_by = auth.uid()
   where s.workspace_id = p_workspace_id
  returning * into v_row;
  return jsonb_build_object('aiEnabled', v_row.ai_enabled, 'questionsEnabled', v_row.questions_enabled, 'interviewsEnabled', v_row.interviews_enabled, 'meetingsEnabled', v_row.meetings_enabled, 'resumeMatchEnabled', v_row.resume_match_enabled,
                            'overageEnabled', v_row.overage_enabled, 'overageNoCap', v_row.overage_no_cap, 'overageCapUsd', v_row.overage_cap_usd);
end;
$function$;
revoke all on function public.set_ai_settings(uuid, jsonb) from public, anon;
grant execute on function public.set_ai_settings(uuid, jsonb) to authenticated;

-- Same as the live definition, plus the job of a resume match (through the application) and of a criteria extraction (the job itself).

create or replace function public.ai_usage_job_title_of(p_feature text, p_source_id text)
returns text
language sql
stable
security definer
set search_path to ''
as $function$
  select left(f.job_title, 120)
    from public.application_flows f
   where f.id = case
           when p_feature in ('interview', 'interview_reevaluate') then (select i.flow_id from public.ai_interviews i where i.id::text = p_source_id)
           when p_feature = 'meeting_transcript' then (select c.flow_id from public.meeting_audio_segments s join public.candidate_interviews c on c.id = s.interview_id where s.id::text = p_source_id)
           when p_feature = 'meeting_minutes' then (select c.flow_id from public.candidate_interviews c where c.id::text = p_source_id)
           when p_feature = 'resume_match' then (select a.flow_id from public.applicants a where a.id::text = p_source_id)
           when p_feature = 'resume_match_criteria' then (select j.id from public.application_flows j where j.id::text = p_source_id)
         end
$function$;
revoke all on function public.ai_usage_job_title_of(text, text) from public, anon, authenticated;
grant execute on function public.ai_usage_job_title_of(text, text) to service_role;

create or replace function public.ai_usage_fill_job_title()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  -- A resume match keeps its job (for the usage history), like an AI question does through ai_set_usage_flow.
  if new.flow_id is null and new.feature = 'resume_match' then
    new.flow_id := (select a.flow_id from public.applicants a where a.id::text = new.source_id);
  elsif new.flow_id is null and new.feature = 'resume_match_criteria' then
    new.flow_id := (select j.id from public.application_flows j where j.id::text = new.source_id);
  end if;
  if new.job_title is null then
    new.job_title := public.ai_usage_job_title_of(new.feature, new.source_id);
  end if;
  return new;
end;
$function$;
revoke all on function public.ai_usage_fill_job_title() from public, anon, authenticated;
grant execute on function public.ai_usage_fill_job_title() to service_role;

-- Same as the live definition, plus resume matches: one row per run (a redo is a new row), with the job and the candidate.

create or replace function public.get_ai_usage_history(p_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_period public.workspace_ai_periods;
  v_rows jsonb;
  v_extra jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = auth.uid()) then
    raise exception 'Only the owner of the workspace can see the AI usage history.' using errcode = '42501';
  end if;
  select * into v_period from public.workspace_ai_periods p
   where p.workspace_id = p_workspace_id and p.period_start <= now() and p.period_end > now()
   order by p.period_start desc limit 1;
  if v_period.period_start is null then
    return jsonb_build_object('periodStart', null, 'periodEnd', null, 'rows', '[]'::jsonb, 'extra', null);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'at', h.at, 'kind', h.kind, 'jobTitle', h.job_title, 'candidate', h.candidate, 'credits', h.credits,
           'extraCredits', greatest(0, least(h.credits, h.running - v_period.credit_limit))
         ) order by h.at desc), '[]'::jsonb)
    into v_rows
    from (
      select g.*, sum(g.credits) over (order by g.at, g.credits rows between unbounded preceding and current row) as running
        from (
          select u.at, u.kind,
                 coalesce(f.job_title, f2.job_title, f3.job_title, u.job_title) as job_title,
                 coalesce(a.candidate_name, a2.candidate_name, a3.candidate_name, i.candidate_email, c.candidate_email) as candidate,
                 round(u.cost / v_period.credit_nano_usd)::bigint as credits
            from (
              select max(x.occurred_at) as at, x.kind, x.key, sum(x.cost_nano_usd)::numeric as cost,
                     (array_agg(x.flow_id) filter (where x.flow_id is not null))[1] as flow_id,
                     max(x.job_title) as job_title
                from (
                  select e.occurred_at, e.cost_nano_usd, e.flow_id, e.job_title,
                         case when e.feature in ('interview', 'interview_reevaluate') then 'interview' when e.feature in ('resume_match', 'resume_match_criteria') then 'resume_match' else e.feature end as kind,
                         case when e.feature = 'meeting_transcript'
                              then coalesce((select s.interview_id::text from public.meeting_audio_segments s where s.id::text = e.source_id), 'erased:' || coalesce(e.job_title, ''))
                              when e.feature in ('resume_match', 'resume_match_criteria') then e.feature || ':' || e.source_id || ':' || split_part(e.part, ':', 1)
                              else e.source_id end as key
                    from public.ai_usage_events e
                   where e.workspace_id = p_workspace_id and e.period_start = v_period.period_start
                ) x
               group by x.kind, x.key
            ) u
            left join public.ai_interviews i on u.kind = 'interview' and i.id::text = u.key
            left join public.applicants a on a.id = i.applicant_id
            left join public.application_flows f on f.id = i.flow_id
            left join public.candidate_interviews c on u.kind in ('meeting_transcript', 'meeting_minutes') and c.id::text = u.key
            left join public.applicants a2 on a2.id = c.applicant_id
            left join public.application_flows f2 on f2.id = c.flow_id
            left join public.application_flows f3 on u.kind in ('question', 'resume_match') and f3.id = u.flow_id
            left join public.applicants a3 on u.kind = 'resume_match' and split_part(u.key, ':', 1) = 'resume_match' and a3.id::text = split_part(u.key, ':', 2)
        ) g
    ) h;
  select jsonb_build_object(
           'chargedCents', coalesce(sum(ch.amount_cents) filter (where ch.status = 'paid'), 0),
           'toChargeCents', coalesce(sum(ch.amount_cents) filter (where ch.status in ('pending', 'failed')), 0),
           'waivedCredits', coalesce(sum(ch.credits) filter (where ch.status = 'waived'), 0),
           'charges', coalesce(jsonb_agg(jsonb_build_object(
               'at', coalesce(ch.paid_at, ch.created_at), 'kind', ch.kind, 'credits', ch.credits, 'cents', ch.amount_cents, 'status', ch.status
             ) order by ch.id desc), '[]'::jsonb))
    into v_extra
    from public.ai_extra_charges ch
   where ch.workspace_id = p_workspace_id and ch.period_start = v_period.period_start;
  return jsonb_build_object('periodStart', v_period.period_start, 'periodEnd', v_period.period_end, 'rows', v_rows, 'extra', v_extra);
end;
$function$;
revoke all on function public.get_ai_usage_history(uuid) from public, anon;
grant execute on function public.get_ai_usage_history(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. The worker: every 10 seconds, only when something is due
create or replace function public.resume_match_work_pending()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (select 1 from public.resume_matches m
                  where m.state = 'pending' and m.next_at <= now() and (m.lease_until is null or m.lease_until < now()))
$function$;
revoke all on function public.resume_match_work_pending() from public, anon, authenticated;
grant execute on function public.resume_match_work_pending() to service_role;

create or replace function public.resume_match_kick()
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_url text;
begin
  select value into v_url from public.candidate_interview_settings where key = 'resume_match_worker_url';
  if v_url is null or v_url = '' then return; end if;
  if not public.resume_match_work_pending() then return; end if;
  perform net.http_post(url := v_url, headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"action": "tick"}'::jsonb);
end;
$function$;
revoke all on function public.resume_match_kick() from public, anon, authenticated;
grant execute on function public.resume_match_kick() to service_role;

select cron.schedule('resume-match-tick', '10 seconds', $$select public.resume_match_kick()$$);
