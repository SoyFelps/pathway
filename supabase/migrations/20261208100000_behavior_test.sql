-- Behavioral profile (plano-teste-comportamental.md, owner decisions 2026-12-07). A new standard Kanban column "Behavioral" (status key
-- `behavioral`, off by default, placed right after Culture Fit). A candidate moved into it gets an e-mail with a link to 46 pairs of
-- statements weighed on a 5-point bar; the edge function `behavior-test` scores them in code (no AI, no credits) into 7 spectra. The team
-- sees the styles, one interview question per strong style and a note when the answers look careless. Never a decision.
--
--  * behavior_tests: one test per candidate and job (the COMPANY's copy: the result only, never the answers once it is done). Deleted with
--    the job, the workspace or the candidate, like every other candidate datum.
--  * behavior_profiles: the candidate's NELLIO profile, kept only when the candidate ticks "keep my profile for 6 months" (no workspace:
--    it belongs to Nellio, not to a company). One row per e-mail (the latest; a new test with consent replaces it). Reused, on the
--    candidate's choice, by a later application anywhere in Nellio; reuse never extends the 6 months. Deleting a job, company, workspace,
--    candidate or account never touches it; it is deleted when it expires (here, in the kick) or on request (behavior_profile_erase).
--    Service role only: no company ever reads it.
--  * behavior_tokens: the secrets of the public page (behavior.html), stored only as a hash. Service role only.
--  * behavior_test_events: the history shown in the Logs tab. behavior_test_notice_seen: bell notices ("completed the profile").
--  * Worker: every 10 seconds the database expires old links and old profiles and wakes the function only when something is due
--    (candidate_interview_settings key `behavior_test_worker_url`; empty = nothing runs).
--  Additive apart from the replaced status check, status policy and the three board functions (live definitions plus the new key).
--  New tables follow the explicit-grants rule (RLS on, revoke all, exact grants).
--
-- To undo: select cron.unschedule('behavior-test-tick'); drop trigger applicants_behavior_test_stage on public.applicants;
--   drop trigger applicants_behavior_test_deleted on public.applicants; drop table public.behavior_test_notice_seen,
--   public.behavior_test_events, public.behavior_tokens, public.behavior_tests, public.behavior_profiles;
--   drop function public.behavior_test_on_stage_change(), public.behavior_test_on_applicant_deleted(), public.behavior_test_work_pending(),
--   public.behavior_test_kick(), public.get_behavior_test_notices(uuid), public.mark_behavior_test_notice_seen(uuid),
--   public.behavior_profile_erase(text);
--   move every applicant out of 'behavioral' and restore the status check, the policy and the three board functions from
--   20261026100000_ai_interview_stage.sql / 20261101140000_free_plan_locks.sql;
--   delete from public.candidate_interview_settings where key = 'behavior_test_worker_url'.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. The new standard column
alter table public.applicants drop constraint if exists applicants_status_check;
alter table public.applicants add constraint applicants_status_check check (
  status in ('failed', 'new', 'screening', 'team_fit', 'behavioral', 'skill_fit', 'ai_interview', 'interview', 'promising', 'offer', 'withdrawn', 'hired')
  or status ~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
);

drop policy if exists "workspace applicant reviewers can update applicant status" on public.applicants;
create policy "workspace applicant reviewers can update applicant status" on public.applicants
  for update to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'applicants') and public.workspace_user_has_active_subscription(workspace_id))
  with check (
    (status = any (array['failed', 'new', 'screening', 'team_fit', 'behavioral', 'skill_fit', 'ai_interview', 'interview', 'promising', 'offer', 'withdrawn', 'hired'])
      or status ~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    and public.workspace_user_has_permission(workspace_id, 'applicants')
    and public.workspace_user_has_active_subscription(workspace_id)
  );

create or replace function public.create_custom_stage(p_workspace_id uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
  v_default jsonb := '["screening","team_fit","behavioral","skill_fit","ai_interview","interview","promising","offer","withdrawn"]'::jsonb;
  v_row public.workspace_board_settings%rowtype;
  v_order jsonb;
  v_key text;
begin
  if auth.uid() is null or not public.workspace_user_has_permission(p_workspace_id, 'customize_stages') then
    raise exception 'You do not have permission to customize the stages.' using errcode = '42501';
  end if;
  perform 1 from public.workspaces w where w.id = p_workspace_id for update;
  if char_length(v_name) < 1 or char_length(v_name) > 30 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Name the column with 1 to 30 characters.' using errcode = '22023';
  end if;
  if lower(replace(v_name, '_', ' ')) = any (array['failed','new','screening','team fit','culture fit','behavioral','skill fit','ai interview','interview','promising','offer','withdrawn','hired']) then
    raise exception 'That name is already used by a standard column.' using errcode = '23505';
  end if;
  if exists (select 1 from public.workspace_custom_stages s where s.workspace_id = p_workspace_id and lower(s.name) = lower(v_name)) then
    raise exception 'A column with this name already exists.' using errcode = '23505';
  end if;
  if (select count(*) from public.workspace_custom_stages s where s.workspace_id = p_workspace_id) >= 5 then
    raise exception 'You can create up to 5 custom columns.' using errcode = '23514';
  end if;
  insert into public.workspace_custom_stages (workspace_id, name) values (p_workspace_id, v_name) returning id into v_id;
  v_key := 'custom:' || v_id::text;
  select * into v_row from public.workspace_board_settings b where b.workspace_id = p_workspace_id;
  v_order := case when found and jsonb_array_length(v_row.stage_order) > 0 then v_row.stage_order else v_default end;
  insert into public.workspace_board_settings as b (workspace_id, stage_order, stage_enabled, updated_at)
  values (p_workspace_id, v_order || to_jsonb(v_key), jsonb_build_object(v_key, true), now())
  on conflict (workspace_id) do update set
    stage_order = excluded.stage_order,
    stage_enabled = b.stage_enabled || jsonb_build_object(v_key, true),
    updated_at = now();
  return jsonb_build_object('id', v_id, 'name', v_name);
end;
$function$;

create or replace function public.rename_custom_stage(p_workspace_id uuid, p_stage_id uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_name text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null or not public.workspace_user_has_permission(p_workspace_id, 'customize_stages') then
    raise exception 'You do not have permission to customize the stages.' using errcode = '42501';
  end if;
  perform 1 from public.workspaces w where w.id = p_workspace_id for update;
  if char_length(v_name) < 1 or char_length(v_name) > 30 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Name the column with 1 to 30 characters.' using errcode = '22023';
  end if;
  if lower(replace(v_name, '_', ' ')) = any (array['failed','new','screening','team fit','culture fit','behavioral','skill fit','ai interview','interview','promising','offer','withdrawn','hired']) then
    raise exception 'That name is already used by a standard column.' using errcode = '23505';
  end if;
  if exists (select 1 from public.workspace_custom_stages s where s.workspace_id = p_workspace_id and lower(s.name) = lower(v_name) and s.id <> p_stage_id) then
    raise exception 'A column with this name already exists.' using errcode = '23505';
  end if;
  update public.workspace_custom_stages set name = v_name where id = p_stage_id and workspace_id = p_workspace_id;
  if not found then raise exception 'That column no longer exists. Refresh the board and try again.' using errcode = '23503'; end if;
  return jsonb_build_object('id', p_stage_id, 'name', v_name);
end;
$function$;

create or replace function public.save_board_settings(p_workspace_id uuid, p_order jsonb, p_enabled jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_standard text[] := array['screening','team_fit','behavioral','skill_fit','ai_interview','interview','promising','offer','withdrawn'];
  v_custom text[];
  v_valid text[];
  v_order text[] := '{}';
  v_enabled jsonb := '{}'::jsonb;
  v_existing jsonb;
  v_key text;
  v_value jsonb;
begin
  if auth.uid() is null or not public.workspace_user_has_permission(p_workspace_id, 'customize_stages') then
    raise exception 'You do not have permission to customize the stages.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_order) is distinct from 'array' or jsonb_typeof(p_enabled) is distinct from 'object' then
    raise exception 'The stage settings are invalid.' using errcode = '22023';
  end if;
  perform 1 from public.workspaces w where w.id = p_workspace_id for update;
  select coalesce((select b.stage_enabled from public.workspace_board_settings b where b.workspace_id = p_workspace_id), '{}'::jsonb) into v_existing;
  select coalesce(array_agg('custom:' || s.id::text), '{}') into v_custom from public.workspace_custom_stages s where s.workspace_id = p_workspace_id;
  v_valid := v_standard || v_custom;
  for v_key in select jsonb_array_elements_text(p_order) loop
    if not (v_key = any (v_valid)) then raise exception 'The stage order contains an unknown stage. Refresh the board and try again.' using errcode = '22023'; end if;
    if not (v_key = any (v_order)) then v_order := v_order || v_key; end if;
  end loop;
  foreach v_key in array v_valid loop
    if not (v_key = any (v_order)) then v_order := v_order || v_key; end if;
  end loop;
  for v_key, v_value in select * from jsonb_each(p_enabled) loop
    if not (v_key = any (v_valid || array['hired'])) then raise exception 'The stage settings contain an unknown stage. Refresh the board and try again.' using errcode = '22023'; end if;
    if jsonb_typeof(v_value) <> 'boolean' then raise exception 'The stage settings are invalid.' using errcode = '22023'; end if;
    -- turning a column off is refused while it holds applicants (a column already stored as off is left alone)
    if v_value = 'false'::jsonb and v_existing -> v_key is distinct from 'false'::jsonb
       and exists (select 1 from public.applicants a where a.workspace_id = p_workspace_id and a.status = v_key) then
      raise exception 'A column that contains applicants cannot be turned off. Move them to another stage first.' using errcode = '23503';
    end if;
    v_enabled := v_enabled || jsonb_build_object(v_key, v_value);
  end loop;
  insert into public.workspace_board_settings (workspace_id, stage_order, stage_enabled, updated_at)
  values (p_workspace_id, to_jsonb(v_order), v_enabled, now())
  on conflict (workspace_id) do update set stage_order = excluded.stage_order, stage_enabled = excluded.stage_enabled, updated_at = now();
  return jsonb_build_object('order', to_jsonb(v_order), 'enabled', v_enabled);
end;
$function$;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. The candidate's Nellio profile (only with consent; reusable for 6 months; no company reads it)
create table public.behavior_profiles (
  email text primary key check (char_length(email) between 3 and 254 and email = lower(btrim(email))),
  statement_set text not null check (statement_set in ('v1')),
  -- the 7 spectra (position -100..100 and band) and the coherence note; never the answers
  result jsonb not null check (jsonb_typeof(result) = 'object' and pg_column_size(result) <= 4000),
  completed_at timestamptz not null,
  expires_at timestamptz not null,
  consented_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index behavior_profiles_expires_idx on public.behavior_profiles (expires_at);
create trigger behavior_profiles_set_updated_at before update on public.behavior_profiles for each row execute function public.set_updated_at();
alter table public.behavior_profiles enable row level security;
revoke all on public.behavior_profiles from public, anon, authenticated;
grant all on public.behavior_profiles to service_role;
comment on table public.behavior_profiles is 'Behavioral profile kept by Nellio (not by a company) with the candidate''s consent, reusable for 6 months. Service role only.';

-- ---------------------------------------------------------------------------------------------------------------
-- 3. The test of each candidate (the company's copy)
create table public.behavior_tests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  flow_id uuid not null references public.application_flows (id) on delete cascade,
  candidate_email text not null check (char_length(candidate_email) between 3 and 254 and candidate_email = lower(btrim(candidate_email))),
  applicant_id uuid references public.applicants (id) on delete set null,
  company_id uuid references public.workspace_companies (id) on delete set null,
  -- pending: to be sent by the function. blocked: could not be sent (no paid plan). invited / started / completed: the candidate's way.
  -- expired: the link ran out. cancelled: the card left the column before the candidate started, or the team cancelled it.
  state text not null default 'pending' check (state in ('pending', 'blocked', 'invited', 'started', 'completed', 'expired', 'cancelled')),
  blocked_reason text check (blocked_reason is null or blocked_reason in ('no_plan')),
  statement_set text check (statement_set is null or statement_set in ('v1')),
  -- the pairs in this person's order, each with its side ({"id": "org_1", "s": 0|1}); kept so the page does not reshuffle between visits
  item_order jsonb not null default '[]'::jsonb check (jsonb_typeof(item_order) = 'array'),
  -- answers given so far (emptied when the test is completed: the company keeps the result only)
  progress jsonb not null default '{}'::jsonb check (jsonb_typeof(progress) = 'object' and pg_column_size(progress) <= 4000),
  result jsonb check (result is null or jsonb_typeof(result) = 'object'),
  -- when the result was reused from a Nellio profile: the date of the test it came from (never which company or job)
  reused_from_completed_at timestamptz,
  language text check (language is null or language in ('en', 'pt', 'es')),
  sent_by uuid references auth.users (id) on delete set null,
  invited_at timestamptz,
  reminder_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz,
  notice_at timestamptz,
  attempts int not null default 0,
  next_at timestamptz not null default now(),
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((state = 'blocked') = (blocked_reason is not null)),
  check ((state = 'completed') = (result is not null))
);
-- One test in play per candidate and job. A finished, expired or cancelled one does not block a new one.
create unique index behavior_tests_one_open_idx on public.behavior_tests (flow_id, candidate_email) where state in ('pending', 'blocked', 'invited', 'started');
create index behavior_tests_workspace_idx on public.behavior_tests (workspace_id);
create index behavior_tests_flow_email_idx on public.behavior_tests (flow_id, candidate_email);
create index behavior_tests_due_idx on public.behavior_tests (next_at) where state = 'pending';
create index behavior_tests_open_idx on public.behavior_tests (expires_at) where state in ('invited', 'started');
create trigger behavior_tests_set_updated_at before update on public.behavior_tests for each row execute function public.set_updated_at();
alter table public.behavior_tests enable row level security;
revoke all on public.behavior_tests from public, anon, authenticated;
-- The browser reads the state and the result; never the answers in progress, the order or the worker columns.
grant select (id, workspace_id, flow_id, candidate_email, applicant_id, company_id, state, blocked_reason, statement_set, result, reused_from_completed_at,
              language, sent_by, invited_at, reminder_at, started_at, completed_at, expires_at, notice_at, created_at, updated_at)
  on public.behavior_tests to authenticated;
grant all on public.behavior_tests to service_role;
create policy "applicant reviewers can read behavior tests" on public.behavior_tests
  for select to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'applicants'));
comment on table public.behavior_tests is 'Behavioral profile of a candidate for one job (self-reported styles; never a decision). Written by the behavior-test function only. Browser: read only.';

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Secrets of the public page, history, bell notices
create table public.behavior_tokens (
  token_hash text primary key check (char_length(token_hash) = 64),
  test_id uuid not null references public.behavior_tests (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index behavior_tokens_test_idx on public.behavior_tokens (test_id);
alter table public.behavior_tokens enable row level security;
revoke all on public.behavior_tokens from public, anon, authenticated;
grant all on public.behavior_tokens to service_role;
comment on table public.behavior_tokens is 'Hashed secrets of the behavioral profile page. Service role only.';

create table public.behavior_test_events (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null references public.behavior_tests (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('sent', 'resent', 'reminder', 'started', 'completed', 'reused', 'expired', 'cancelled', 'blocked')),
  actor text not null check (actor in ('recruiter', 'candidate', 'system')),
  actor_user_id uuid references auth.users (id) on delete set null,
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) <= 2000),
  created_at timestamptz not null default now()
);
create index behavior_test_events_test_idx on public.behavior_test_events (test_id, created_at);
create index behavior_test_events_workspace_idx on public.behavior_test_events (workspace_id);
alter table public.behavior_test_events enable row level security;
revoke all on public.behavior_test_events from public, anon, authenticated;
grant select on public.behavior_test_events to authenticated;
grant all on public.behavior_test_events to service_role;
create policy "applicant reviewers can read behavior test events" on public.behavior_test_events
  for select to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'applicants'));
comment on table public.behavior_test_events is 'History of a behavioral profile test. Browser: read only.';

create table public.behavior_test_notice_seen (
  user_id uuid not null,
  test_id uuid not null references public.behavior_tests (id) on delete cascade,
  notice_at timestamptz not null,
  seen_at timestamptz not null default now(),
  primary key (user_id, test_id)
);
alter table public.behavior_test_notice_seen enable row level security;
revoke all on public.behavior_test_notice_seen from public, anon, authenticated;
grant all on public.behavior_test_notice_seen to service_role;
comment on table public.behavior_test_notice_seen is 'Bell notices of completed behavioral profiles already seen. Written only through mark_behavior_test_notice_seen.';

-- ---------------------------------------------------------------------------------------------------------------
-- 5. Triggers on the applicants
-- Entering the Behavioral column creates the test to be sent; leaving it cancels the test while the candidate has not started.
create or replace function public.behavior_test_on_stage_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(new.candidate_email));
  v_row record;
begin
  if new.status is not distinct from old.status then return null; end if;
  if new.status = 'behavioral' then
    insert into public.behavior_tests (workspace_id, flow_id, candidate_email, applicant_id, company_id, state, next_at)
    select new.workspace_id, new.flow_id, v_email, new.id, f.company_id, 'pending', now()
      from public.application_flows f where f.id = new.flow_id
    on conflict (flow_id, candidate_email) where state in ('pending', 'blocked', 'invited', 'started') do nothing;
  elsif old.status = 'behavioral' then
    for v_row in
      update public.behavior_tests t set state = 'cancelled', blocked_reason = null
       where t.flow_id = new.flow_id and t.candidate_email = v_email and t.state in ('pending', 'blocked', 'invited')
      returning t.id, t.workspace_id
    loop
      insert into public.behavior_test_events (test_id, workspace_id, kind, actor, data) values (v_row.id, v_row.workspace_id, 'cancelled', 'system', '{"reason":"left_column"}'::jsonb);
      delete from public.behavior_tokens where test_id = v_row.id;
    end loop;
  end if;
  return null;
end;
$$;
revoke all on function public.behavior_test_on_stage_change() from public, anon, authenticated;

create trigger applicants_behavior_test_stage
after update of status on public.applicants
for each row execute function public.behavior_test_on_stage_change();

-- Deleting the last application of a candidate deletes the company's tests, tokens and history (never the Nellio profile).
create or replace function public.behavior_test_on_applicant_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(old.candidate_email));
begin
  if not exists (
    select 1 from public.applicants a
     where a.flow_id = old.flow_id and lower(btrim(a.candidate_email)) = v_email and a.id <> old.id
  ) then
    delete from public.behavior_tests where flow_id = old.flow_id and candidate_email = v_email;
  end if;
  return null;
end;
$$;
revoke all on function public.behavior_test_on_applicant_deleted() from public, anon, authenticated;

create trigger applicants_behavior_test_deleted
after delete on public.applicants
for each row execute function public.behavior_test_on_applicant_deleted();

-- ---------------------------------------------------------------------------------------------------------------
-- 6. Bell notices: a candidate completed the profile (same people as the other candidate notices: the job's responsible people, or everyone
-- with access to the candidates when nobody is named; only what happened after the person joined the workspace).
create or replace function public.get_behavior_test_notices(p_workspace_id uuid)
returns table (test_id uuid, flow_id uuid, job_title text, company_name text, candidate_name text, candidate_email text, reused boolean, notice_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or not public.workspace_user_has_permission(p_workspace_id, 'applicants') then
    raise exception 'You do not have access to applicants in this workspace.' using errcode = '42501';
  end if;
  return query
  select b.id, b.flow_id, f.job_title, coalesce(wc.name, w.name),
         coalesce((select a.candidate_name from public.applicants a where a.id = b.applicant_id), b.candidate_email),
         b.candidate_email, b.reused_from_completed_at is not null, b.notice_at
  from public.behavior_tests b
  join public.application_flows f on f.id = b.flow_id
  join public.workspaces w on w.id = b.workspace_id
  left join public.workspace_companies wc on wc.id = f.company_id
  where b.workspace_id = p_workspace_id
    and b.state = 'completed'
    and b.notice_at is not null
    and b.notice_at > now() - interval '30 days'
    and (cardinality(f.responsible_user_ids) = 0 or auth.uid() = any (f.responsible_user_ids))
    and b.notice_at > coalesce((select m.created_at from public.workspace_members m where m.workspace_id = b.workspace_id and m.user_id = auth.uid()), '-infinity'::timestamptz)
    and not exists (select 1 from public.behavior_test_notice_seen s where s.test_id = b.id and s.user_id = auth.uid() and s.notice_at = b.notice_at)
  order by b.notice_at desc
  limit 50;
end;
$$;
revoke all on function public.get_behavior_test_notices(uuid) from public, anon;
grant execute on function public.get_behavior_test_notices(uuid) to authenticated, service_role;

create or replace function public.mark_behavior_test_notice_seen(p_test_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace uuid;
  v_notice timestamptz;
begin
  select b.workspace_id, b.notice_at into v_workspace, v_notice from public.behavior_tests b where b.id = p_test_id;
  if auth.uid() is null or v_workspace is null or not public.workspace_user_has_permission(v_workspace, 'applicants') then
    raise exception 'You do not have access to applicants in this workspace.' using errcode = '42501';
  end if;
  if v_notice is null then return; end if;
  insert into public.behavior_test_notice_seen (user_id, test_id, notice_at)
  values (auth.uid(), p_test_id, v_notice)
  on conflict (user_id, test_id) do update set notice_at = excluded.notice_at, seen_at = now();
end;
$$;
revoke all on function public.mark_behavior_test_notice_seen(uuid) from public, anon;
grant execute on function public.mark_behavior_test_notice_seen(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 7. Erasure of a Nellio profile at the candidate's request (by hand for now; a candidate button comes later). Returns true when one was deleted.
create or replace function public.behavior_profile_erase(p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_found boolean;
begin
  delete from public.behavior_profiles where email = lower(btrim(coalesce(p_email, '')));
  get diagnostics v_found = row_count;
  return v_found;
end;
$$;
revoke all on function public.behavior_profile_erase(text) from public, anon, authenticated;
grant execute on function public.behavior_profile_erase(text) to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 8. The worker: every 10 seconds the links that ran out expire here, expired Nellio profiles are deleted, and the function is woken only
-- when something is due (a test to send, or a reminder on day 4 of 7 to candidates who have not started).
create or replace function public.behavior_test_work_pending()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.behavior_tests t
                  where t.state = 'pending' and t.next_at <= now() and (t.lease_until is null or t.lease_until < now()))
      or exists (select 1 from public.behavior_tests t
                  where t.state = 'invited' and t.reminder_at is null and t.invited_at <= now() - interval '3 days' and t.expires_at > now())
$$;
revoke all on function public.behavior_test_work_pending() from public, anon, authenticated;
grant execute on function public.behavior_test_work_pending() to service_role;

create or replace function public.behavior_test_kick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_row record;
begin
  for v_row in
    update public.behavior_tests t set state = 'expired'
     where t.state in ('invited', 'started') and t.expires_at < now()
    returning t.id, t.workspace_id
  loop
    insert into public.behavior_test_events (test_id, workspace_id, kind, actor) values (v_row.id, v_row.workspace_id, 'expired', 'system');
  end loop;
  delete from public.behavior_tokens where expires_at < now() - interval '1 day';
  delete from public.behavior_profiles where expires_at < now();

  select value into v_url from public.candidate_interview_settings where key = 'behavior_test_worker_url';
  if v_url is null or v_url = '' then return; end if;
  if not public.behavior_test_work_pending() then return; end if;
  perform net.http_post(url := v_url, headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"action": "tick"}'::jsonb);
end;
$$;
revoke all on function public.behavior_test_kick() from public, anon, authenticated;
grant execute on function public.behavior_test_kick() to service_role;

select cron.schedule('behavior-test-tick', '10 seconds', $$select public.behavior_test_kick()$$);
