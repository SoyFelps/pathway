-- Culture fit (plano-fit-cultural.md, owner decisions 2026-12-07). A company describes its culture once (one person, answering in the app or
-- through an e-mailed link; a newer answer replaces the older one), and a candidate moved into the "Culture Fit" column (key team_fit) gets an
-- e-mail with a link to the same exercise. The edge function `culture-test` scores both answers and the team sees only a level (high, medium,
-- low), the points in common and the points to talk about. Never a decision. No AI, so no AI credits.
--
--  * culture_profiles: the culture of a company (one row per company, overwritten by each new answer).
--  * culture_raters: the e-mailed invitation to describe a company's culture (at most one open per company).
--  * culture_tests: one test per candidate and job; the trigger on the stage creates it as 'pending' and the function sends it (or blocks it:
--    no plan, no company, no culture, switched off on the job). The internal correlation (fit_score) is never granted to the browser.
--  * culture_tokens: the secrets of the public page (culture.html), stored only as a hash. Service role only.
--  * culture_test_events: the history shown in the Logs tab. culture_test_notice_seen: bell notices ("completed the test").
--  * application_flows.culture_test_enabled: the switch of a job (on by default); live, never an unpublished change.
--  * Worker: every 10 seconds the database expires old links and wakes the function only when something is due
--    (candidate_interview_settings key `culture_test_worker_url`; empty = nothing runs).
--  Additive: no existing data changes. New tables follow the explicit-grants rule (RLS on, revoke all, exact grants).
--
-- To undo: select cron.unschedule('culture-test-tick'); drop trigger applicants_culture_test_stage on public.applicants;
--   drop trigger applicants_culture_test_deleted on public.applicants; drop table public.culture_test_notice_seen, public.culture_test_events,
--   public.culture_tokens, public.culture_tests, public.culture_raters, public.culture_profiles;
--   drop function public.culture_test_on_stage_change(), public.culture_test_on_applicant_deleted(), public.culture_test_work_pending(),
--   public.culture_test_kick(), public.get_culture_test_notices(uuid), public.mark_culture_test_notice_seen(uuid), public.set_flow_culture_test(uuid, boolean);
--   alter table public.application_flows drop column culture_test_enabled; restore set_flow_updated_at from 20261204100000_resume_match.sql;
--   delete from public.candidate_interview_settings where key = 'culture_test_worker_url'.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. The switch of a job
alter table public.application_flows add column if not exists culture_test_enabled boolean not null default true;
comment on column public.application_flows.culture_test_enabled is 'Send the culture fit test to candidates who enter the Culture Fit column (team_fit). Live: never an unpublished change.';

-- Same as the live definition (20261204100000_resume_match.sql), plus: the culture switch alone leaves updated_at alone.
create or replace function public.set_flow_updated_at()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if (to_jsonb(new) - 'responsible_user_ids' - 'interview_questions' - 'interview_language' - 'interview_language_manual' - 'resume_requirements' - 'resume_weights_manual' - 'culture_test_enabled' - 'updated_at' - 'flow_data') = (to_jsonb(old) - 'responsible_user_ids' - 'interview_questions' - 'interview_language' - 'interview_language_manual' - 'resume_requirements' - 'resume_weights_manual' - 'culture_test_enabled' - 'updated_at' - 'flow_data')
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
-- 2. The culture of a company
create table public.culture_profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid not null unique references public.workspace_companies (id) on delete cascade,
  statement_set text not null check (statement_set in ('v1')),
  -- {"statement id": points from -3 to 3} for every statement of the set
  scores jsonb not null check (jsonb_typeof(scores) = 'object'),
  -- {"dimension key": average points} (for the summary)
  dimensions jsonb not null check (jsonb_typeof(dimensions) = 'object'),
  answered_by_name text check (answered_by_name is null or char_length(answered_by_name) <= 120),
  answered_by_role text check (answered_by_role is null or char_length(answered_by_role) <= 120),
  answered_by_email text check (answered_by_email is null or char_length(answered_by_email) <= 254),
  answered_by_user_id uuid references auth.users (id) on delete set null,
  answered_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index culture_profiles_workspace_idx on public.culture_profiles (workspace_id);
create trigger culture_profiles_set_updated_at before update on public.culture_profiles for each row execute function public.set_updated_at();
alter table public.culture_profiles enable row level security;
revoke all on public.culture_profiles from public, anon, authenticated;
grant select on public.culture_profiles to authenticated;
grant all on public.culture_profiles to service_role;
create policy "job editors and company managers can read company cultures" on public.culture_profiles
  for select to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'flows') or public.workspace_user_has_permission(workspace_id, 'companies'));
comment on table public.culture_profiles is 'Culture of a company for the culture fit test (one row per company; a new answer replaces it). Written by the culture-test function only.';

create table public.culture_raters (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid not null references public.workspace_companies (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  email text not null check (char_length(email) between 3 and 254 and email = lower(btrim(email))),
  message text check (message is null or char_length(message) <= 1000),
  state text not null default 'invited' check (state in ('invited', 'started', 'completed', 'expired', 'cancelled')),
  -- the steps already answered, so the page opens where the person stopped
  progress jsonb not null default '{}'::jsonb check (jsonb_typeof(progress) = 'object' and pg_column_size(progress) <= 8000),
  item_order jsonb not null default '[]'::jsonb check (jsonb_typeof(item_order) = 'array'),
  role_title text check (role_title is null or char_length(role_title) <= 120),
  invited_by uuid references auth.users (id) on delete set null,
  invited_at timestamptz not null default now(),
  reminder_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index culture_raters_one_open_idx on public.culture_raters (company_id) where state in ('invited', 'started');
create index culture_raters_workspace_idx on public.culture_raters (workspace_id);
create trigger culture_raters_set_updated_at before update on public.culture_raters for each row execute function public.set_updated_at();
alter table public.culture_raters enable row level security;
revoke all on public.culture_raters from public, anon, authenticated;
grant select (id, workspace_id, company_id, name, email, message, state, role_title, invited_by, invited_at, reminder_at, started_at, completed_at, expires_at, created_at, updated_at)
  on public.culture_raters to authenticated;
grant all on public.culture_raters to service_role;
create policy "company managers can read culture invitations" on public.culture_raters
  for select to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'companies'));
comment on table public.culture_raters is 'Invitation (by e-mail, no account) to describe the culture of a company. Written by the culture-test function only.';

-- ---------------------------------------------------------------------------------------------------------------
-- 3. The test of each candidate
create table public.culture_tests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  flow_id uuid not null references public.application_flows (id) on delete cascade,
  candidate_email text not null check (char_length(candidate_email) between 3 and 254 and candidate_email = lower(btrim(candidate_email))),
  applicant_id uuid references public.applicants (id) on delete set null,
  company_id uuid references public.workspace_companies (id) on delete set null,
  -- pending: to be sent by the function. blocked: could not be sent (blocked_reason). invited / started / completed: the candidate's way.
  -- expired: the link ran out. cancelled: the card left the column before the candidate started, or the team cancelled it.
  state text not null default 'pending' check (state in ('pending', 'blocked', 'invited', 'started', 'completed', 'expired', 'cancelled')),
  blocked_reason text check (blocked_reason is null or blocked_reason in ('no_plan', 'no_company', 'no_culture', 'disabled')),
  statement_set text check (statement_set is null or statement_set in ('v1')),
  item_order jsonb not null default '[]'::jsonb check (jsonb_typeof(item_order) = 'array'),
  progress jsonb not null default '{}'::jsonb check (jsonb_typeof(progress) = 'object' and pg_column_size(progress) <= 8000),
  answers jsonb check (answers is null or jsonb_typeof(answers) = 'object'),
  -- the company's culture when the test was sent (a later change of the culture never changes this result)
  company_scores jsonb check (company_scores is null or jsonb_typeof(company_scores) = 'object'),
  -- what the panel shows: dimensions of both sides, points in common, points to talk about, the candidate's top and least
  result jsonb check (result is null or jsonb_typeof(result) = 'object'),
  fit_score numeric(4, 3) check (fit_score is null or fit_score between -1 and 1),
  fit_level text check (fit_level is null or fit_level in ('high', 'medium', 'low')),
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
  check ((state = 'completed') = (fit_level is not null))
);
-- One test in play per candidate and job. A finished, expired or cancelled one does not block a new one.
create unique index culture_tests_one_open_idx on public.culture_tests (flow_id, candidate_email) where state in ('pending', 'blocked', 'invited', 'started');
create index culture_tests_workspace_idx on public.culture_tests (workspace_id);
create index culture_tests_flow_email_idx on public.culture_tests (flow_id, candidate_email);
create index culture_tests_due_idx on public.culture_tests (next_at) where state = 'pending';
create index culture_tests_open_idx on public.culture_tests (expires_at) where state in ('invited', 'started');
create trigger culture_tests_set_updated_at before update on public.culture_tests for each row execute function public.set_updated_at();
alter table public.culture_tests enable row level security;
revoke all on public.culture_tests from public, anon, authenticated;
-- The browser reads the state, the level and what the panel shows; never the answers, the correlation or the worker columns.
grant select (id, workspace_id, flow_id, candidate_email, applicant_id, company_id, state, blocked_reason, statement_set, result, fit_level, language, sent_by,
              invited_at, reminder_at, started_at, completed_at, expires_at, notice_at, created_at, updated_at)
  on public.culture_tests to authenticated;
grant all on public.culture_tests to service_role;
create policy "applicant reviewers can read culture tests" on public.culture_tests
  for select to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'applicants'));
comment on table public.culture_tests is 'Culture fit test of a candidate (level and what to talk about; never a decision). Written by the culture-test function only. Browser: read only.';

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Secrets of the public page, history, bell notices
create table public.culture_tokens (
  token_hash text primary key check (char_length(token_hash) = 64),
  kind text not null check (kind in ('candidate', 'rater')),
  test_id uuid references public.culture_tests (id) on delete cascade,
  rater_id uuid references public.culture_raters (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  check ((kind = 'candidate' and test_id is not null and rater_id is null) or (kind = 'rater' and rater_id is not null and test_id is null))
);
create index culture_tokens_test_idx on public.culture_tokens (test_id) where test_id is not null;
create index culture_tokens_rater_idx on public.culture_tokens (rater_id) where rater_id is not null;
alter table public.culture_tokens enable row level security;
revoke all on public.culture_tokens from public, anon, authenticated;
grant all on public.culture_tokens to service_role;
comment on table public.culture_tokens is 'Hashed secrets of the culture fit page. Service role only.';

create table public.culture_test_events (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null references public.culture_tests (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('sent', 'resent', 'reminder', 'started', 'completed', 'expired', 'cancelled', 'blocked')),
  actor text not null check (actor in ('recruiter', 'candidate', 'system')),
  actor_user_id uuid references auth.users (id) on delete set null,
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) <= 2000),
  created_at timestamptz not null default now()
);
create index culture_test_events_test_idx on public.culture_test_events (test_id, created_at);
create index culture_test_events_workspace_idx on public.culture_test_events (workspace_id);
alter table public.culture_test_events enable row level security;
revoke all on public.culture_test_events from public, anon, authenticated;
grant select on public.culture_test_events to authenticated;
grant all on public.culture_test_events to service_role;
create policy "applicant reviewers can read culture test events" on public.culture_test_events
  for select to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'applicants'));
comment on table public.culture_test_events is 'History of a culture fit test. Browser: read only.';

create table public.culture_test_notice_seen (
  user_id uuid not null,
  test_id uuid not null references public.culture_tests (id) on delete cascade,
  notice_at timestamptz not null,
  seen_at timestamptz not null default now(),
  primary key (user_id, test_id)
);
alter table public.culture_test_notice_seen enable row level security;
revoke all on public.culture_test_notice_seen from public, anon, authenticated;
grant all on public.culture_test_notice_seen to service_role;
comment on table public.culture_test_notice_seen is 'Bell notices of completed culture fit tests already seen. Written only through mark_culture_test_notice_seen.';

-- ---------------------------------------------------------------------------------------------------------------
-- 5. Triggers on the applicants
-- Entering the Culture Fit column (team_fit) creates the test to be sent; leaving it cancels the test while the candidate has not started.
create or replace function public.culture_test_on_stage_change()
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
  if new.status = 'team_fit' then
    insert into public.culture_tests (workspace_id, flow_id, candidate_email, applicant_id, company_id, state, next_at)
    select new.workspace_id, new.flow_id, v_email, new.id, f.company_id, 'pending', now()
      from public.application_flows f where f.id = new.flow_id
    on conflict (flow_id, candidate_email) where state in ('pending', 'blocked', 'invited', 'started') do nothing;
  elsif old.status = 'team_fit' then
    for v_row in
      update public.culture_tests t set state = 'cancelled', blocked_reason = null
       where t.flow_id = new.flow_id and t.candidate_email = v_email and t.state in ('pending', 'blocked', 'invited')
      returning t.id, t.workspace_id
    loop
      insert into public.culture_test_events (test_id, workspace_id, kind, actor, data) values (v_row.id, v_row.workspace_id, 'cancelled', 'system', '{"reason":"left_column"}'::jsonb);
    end loop;
  end if;
  return null;
end;
$$;
revoke all on function public.culture_test_on_stage_change() from public, anon, authenticated;

create trigger applicants_culture_test_stage
after update of status on public.applicants
for each row execute function public.culture_test_on_stage_change();

-- Deleting the last application of a candidate deletes the tests, tokens and history too.
create or replace function public.culture_test_on_applicant_deleted()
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
    delete from public.culture_tests where flow_id = old.flow_id and candidate_email = v_email;
  end if;
  return null;
end;
$$;
revoke all on function public.culture_test_on_applicant_deleted() from public, anon, authenticated;

create trigger applicants_culture_test_deleted
after delete on public.applicants
for each row execute function public.culture_test_on_applicant_deleted();

-- ---------------------------------------------------------------------------------------------------------------
-- 6. The switch of a job (people who can edit jobs). Turning it on sends the tests that were blocked by it.
create or replace function public.set_flow_culture_test(p_flow_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace uuid;
begin
  select f.workspace_id into v_workspace from public.application_flows f where f.id = p_flow_id;
  if auth.uid() is null or v_workspace is null or not public.workspace_user_has_permission(v_workspace, 'flows') then
    raise exception 'You do not have access to jobs in this workspace.' using errcode = '42501';
  end if;
  update public.application_flows set culture_test_enabled = coalesce(p_enabled, true) where id = p_flow_id;
  if coalesce(p_enabled, true) then
    update public.culture_tests set state = 'pending', blocked_reason = null, next_at = now()
     where flow_id = p_flow_id and state = 'blocked' and blocked_reason = 'disabled';
  end if;
end;
$$;
revoke all on function public.set_flow_culture_test(uuid, boolean) from public, anon;
grant execute on function public.set_flow_culture_test(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 7. Bell notices: a candidate completed the test (same people as the other candidate notices: the job's responsible people, or everyone
-- with access to the candidates when nobody is named; only what happened after the person joined the workspace).
create or replace function public.get_culture_test_notices(p_workspace_id uuid)
returns table (test_id uuid, flow_id uuid, job_title text, company_name text, candidate_name text, candidate_email text, fit_level text, notice_at timestamptz)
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
  select c.id, c.flow_id, f.job_title, coalesce(wc.name, w.name),
         coalesce((select a.candidate_name from public.applicants a where a.id = c.applicant_id), c.candidate_email),
         c.candidate_email, c.fit_level, c.notice_at
  from public.culture_tests c
  join public.application_flows f on f.id = c.flow_id
  join public.workspaces w on w.id = c.workspace_id
  left join public.workspace_companies wc on wc.id = f.company_id
  where c.workspace_id = p_workspace_id
    and c.state = 'completed'
    and c.notice_at is not null
    and c.notice_at > now() - interval '30 days'
    and (cardinality(f.responsible_user_ids) = 0 or auth.uid() = any (f.responsible_user_ids))
    and c.notice_at > coalesce((select m.created_at from public.workspace_members m where m.workspace_id = c.workspace_id and m.user_id = auth.uid()), '-infinity'::timestamptz)
    and not exists (select 1 from public.culture_test_notice_seen s where s.test_id = c.id and s.user_id = auth.uid() and s.notice_at = c.notice_at)
  order by c.notice_at desc
  limit 50;
end;
$$;
revoke all on function public.get_culture_test_notices(uuid) from public, anon;
grant execute on function public.get_culture_test_notices(uuid) to authenticated, service_role;

create or replace function public.mark_culture_test_notice_seen(p_test_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace uuid;
  v_notice timestamptz;
begin
  select c.workspace_id, c.notice_at into v_workspace, v_notice from public.culture_tests c where c.id = p_test_id;
  if auth.uid() is null or v_workspace is null or not public.workspace_user_has_permission(v_workspace, 'applicants') then
    raise exception 'You do not have access to applicants in this workspace.' using errcode = '42501';
  end if;
  if v_notice is null then return; end if;
  insert into public.culture_test_notice_seen (user_id, test_id, notice_at)
  values (auth.uid(), p_test_id, v_notice)
  on conflict (user_id, test_id) do update set notice_at = excluded.notice_at, seen_at = now();
end;
$$;
revoke all on function public.mark_culture_test_notice_seen(uuid) from public, anon;
grant execute on function public.mark_culture_test_notice_seen(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 8. The worker: every 10 seconds the links that ran out expire here, and the function is woken only when something is due
-- (a test to send, or a reminder: candidates on day 4 of 7, people describing a culture on day 7 of 14, only if they have not started).
create or replace function public.culture_test_work_pending()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.culture_tests t
                  where t.state = 'pending' and t.next_at <= now() and (t.lease_until is null or t.lease_until < now()))
      or exists (select 1 from public.culture_tests t
                  where t.state = 'invited' and t.reminder_at is null and t.invited_at <= now() - interval '3 days' and t.expires_at > now())
      or exists (select 1 from public.culture_raters r
                  where r.state = 'invited' and r.reminder_at is null and r.invited_at <= now() - interval '7 days' and r.expires_at > now())
$$;
revoke all on function public.culture_test_work_pending() from public, anon, authenticated;
grant execute on function public.culture_test_work_pending() to service_role;

create or replace function public.culture_test_kick()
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
    update public.culture_tests t set state = 'expired'
     where t.state in ('invited', 'started') and t.expires_at < now()
    returning t.id, t.workspace_id
  loop
    insert into public.culture_test_events (test_id, workspace_id, kind, actor) values (v_row.id, v_row.workspace_id, 'expired', 'system');
  end loop;
  update public.culture_raters r set state = 'expired' where r.state in ('invited', 'started') and r.expires_at < now();

  select value into v_url from public.candidate_interview_settings where key = 'culture_test_worker_url';
  if v_url is null or v_url = '' then return; end if;
  if not public.culture_test_work_pending() then return; end if;
  perform net.http_post(url := v_url, headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"action": "tick"}'::jsonb);
end;
$$;
revoke all on function public.culture_test_kick() from public, anon, authenticated;
grant execute on function public.culture_test_kick() to service_role;

select cron.schedule('culture-test-tick', '10 seconds', $$select public.culture_test_kick()$$);
