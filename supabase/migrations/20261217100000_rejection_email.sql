-- Automatic rejection e-mail (owner decisions 2026-12-17). Each company (Companies page) can switch on an e-mail that is sent to a
-- candidate 24 hours after they ENTER the Failed column of one of its jobs. Off by default. The text starts as the default of the job's
-- language; once the company edits it, its own text goes to every job of that company, whatever the language (one text).
-- Placeholders {name}, {job} and {company} are replaced when the e-mail is built.
--
--  * company_rejection_settings: the switch and the edited text of a company (no row, or custom_body null, = the default text).
--  * rejection_emails: one row per entry into Failed (pending), then sent / cancelled / failed. It is also the history of the Logs tab.
--  Rules (owner): only candidates who enter Failed while the switch is on (nobody already there); leaving Failed within the 24 hours cancels;
--  deleting the candidate within the 24 hours means nothing is sent (the rows go with the candidate); auto-fail waits 24 hours too; a repeat
--  application that inherits Failed does not send another one; one e-mail per candidate (all applications of the same address to the same
--  job move together); turning the switch off cancels what was waiting; the team can cancel a waiting one (people who review candidates).
--  The edge function `rejection-email` sends what is due (woken every minute, only when something is due; candidate_interview_settings key
--  `rejection_email_worker_url`; empty = nothing runs). From the no-reply address; it does not accept replies.
--  Additive: no existing data changes. New tables follow the explicit-grants rule (RLS on, revoke all, exact grants).
--
-- To undo: select cron.unschedule('rejection-email-tick'); drop trigger applicants_rejection_email_stage on public.applicants;
--   drop trigger applicants_rejection_email_insert on public.applicants; drop trigger applicants_rejection_email_deleted on public.applicants;
--   drop table public.rejection_emails, public.company_rejection_settings;
--   drop function public.rejection_email_on_stage_change(), public.rejection_email_on_applicant_inserted(), public.rejection_email_on_applicant_deleted(),
--   public.set_company_rejection_email(uuid, boolean, text, boolean), public.cancel_rejection_emails(uuid[]), public.rejection_email_work_pending(),
--   public.rejection_email_kick(), public.rejection_email_schedule(uuid, uuid, text);
--   delete from public.candidate_interview_settings where key = 'rejection_email_worker_url'.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. The setting of each company
create table public.company_rejection_settings (
  company_id uuid primary key references public.workspace_companies (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  enabled boolean not null default false,
  custom_body text check (custom_body is null or char_length(custom_body) between 1 and 5000),
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index company_rejection_settings_workspace_idx on public.company_rejection_settings (workspace_id);
create trigger company_rejection_settings_set_updated_at before update on public.company_rejection_settings for each row execute function public.set_updated_at();
alter table public.company_rejection_settings enable row level security;
revoke all on public.company_rejection_settings from public, anon, authenticated;
grant select on public.company_rejection_settings to authenticated;
grant all on public.company_rejection_settings to service_role;
create policy "company managers can read rejection settings" on public.company_rejection_settings
  for select to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'companies'));
comment on table public.company_rejection_settings is 'Automatic rejection e-mail of a company (switch + edited text; null text = the default of the job language). Written only by set_company_rejection_email.';

-- ---------------------------------------------------------------------------------------------------------------
-- 2. The e-mails: waiting, sent, cancelled or failed
create table public.rejection_emails (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  flow_id uuid not null references public.application_flows (id) on delete cascade,
  candidate_email text not null check (char_length(candidate_email) between 3 and 254 and candidate_email = lower(btrim(candidate_email))),
  company_id uuid references public.workspace_companies (id) on delete set null,
  state text not null default 'pending' check (state in ('pending', 'sent', 'cancelled', 'failed')),
  -- team: cancelled in the app; left_failed: the card left Failed; turned_off: the company switched it off (or was deleted);
  -- not_failed: at sending time the candidate was no longer in Failed.
  cancel_reason text check (cancel_reason is null or cancel_reason in ('team', 'left_failed', 'turned_off', 'not_failed')),
  cancelled_by uuid references auth.users (id) on delete set null,
  cancelled_at timestamptz,
  send_at timestamptz not null,
  sent_at timestamptz,
  language text check (language is null or language in ('en', 'pt', 'es')),
  attempts int not null default 0,
  next_at timestamptz not null,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((state = 'cancelled') = (cancel_reason is not null)),
  check ((state = 'sent') = (sent_at is not null))
);
-- At most one waiting per candidate and job.
create unique index rejection_emails_one_pending_idx on public.rejection_emails (flow_id, candidate_email) where state = 'pending';
create index rejection_emails_workspace_idx on public.rejection_emails (workspace_id);
create index rejection_emails_flow_email_idx on public.rejection_emails (flow_id, candidate_email);
create index rejection_emails_company_idx on public.rejection_emails (company_id);
create index rejection_emails_cancelled_by_idx on public.rejection_emails (cancelled_by);
create index rejection_emails_due_idx on public.rejection_emails (next_at) where state = 'pending';
create trigger rejection_emails_set_updated_at before update on public.rejection_emails for each row execute function public.set_updated_at();
alter table public.rejection_emails enable row level security;
revoke all on public.rejection_emails from public, anon, authenticated;
-- The browser reads the state and the dates (panel, selection bar, Logs); never the worker columns.
grant select (id, workspace_id, flow_id, candidate_email, company_id, state, cancel_reason, cancelled_by, cancelled_at, send_at, sent_at, language, created_at)
  on public.rejection_emails to authenticated;
grant all on public.rejection_emails to service_role;
create policy "applicant reviewers can read rejection e-mails" on public.rejection_emails
  for select to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'applicants'));
comment on table public.rejection_emails is 'Automatic rejection e-mail of a candidate (one per entry into Failed). Written by triggers, cancel_rejection_emails and the rejection-email function. Browser: read only.';

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Scheduling (called by the triggers): only when the job's company has the switch on, 24 hours from now.
create or replace function public.rejection_email_schedule(p_workspace_id uuid, p_flow_id uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid;
  v_language text;
begin
  select f.company_id, f.interview_language into v_company, v_language from public.application_flows f where f.id = p_flow_id;
  if v_company is null then return; end if;
  if not exists (select 1 from public.company_rejection_settings s where s.company_id = v_company and s.enabled) then return; end if;
  insert into public.rejection_emails (workspace_id, flow_id, candidate_email, company_id, state, send_at, next_at, language)
  values (p_workspace_id, p_flow_id, lower(btrim(p_email)), v_company, 'pending', now() + interval '24 hours', now() + interval '24 hours',
          case when v_language in ('en', 'pt', 'es') then v_language else null end)
  on conflict (flow_id, candidate_email) where state = 'pending' do nothing;
end;
$$;
revoke all on function public.rejection_email_schedule(uuid, uuid, text) from public, anon, authenticated;

-- Entering Failed schedules; leaving it cancels what was waiting. Moving a candidate updates every application of the same address
-- and job in one statement: the unique index keeps a single waiting e-mail.
create or replace function public.rejection_email_on_stage_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is not distinct from old.status then return null; end if;
  if new.status = 'failed' then
    perform public.rejection_email_schedule(new.workspace_id, new.flow_id, new.candidate_email);
  elsif old.status = 'failed' then
    update public.rejection_emails r set state = 'cancelled', cancel_reason = 'left_failed', cancelled_at = now(), lease_until = null
     where r.flow_id = new.flow_id and r.candidate_email = lower(btrim(new.candidate_email)) and r.state = 'pending';
  end if;
  return null;
end;
$$;
revoke all on function public.rejection_email_on_stage_change() from public, anon, authenticated;

create trigger applicants_rejection_email_stage
after update of status on public.applicants
for each row execute function public.rejection_email_on_stage_change();

-- An application that arrives in Failed (auto-fail): only a NEW candidate is scheduled. A repeat application that inherits Failed
-- does not send another e-mail.
create or replace function public.rejection_email_on_applicant_inserted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from 'failed' then return null; end if;
  if exists (select 1 from public.applicants a
              where a.flow_id = new.flow_id and lower(btrim(a.candidate_email)) = lower(btrim(new.candidate_email)) and a.id <> new.id) then
    return null;
  end if;
  perform public.rejection_email_schedule(new.workspace_id, new.flow_id, new.candidate_email);
  return null;
end;
$$;
revoke all on function public.rejection_email_on_applicant_inserted() from public, anon, authenticated;

create trigger applicants_rejection_email_insert
after insert on public.applicants
for each row execute function public.rejection_email_on_applicant_inserted();

-- Deleting the last application of a candidate deletes their rejection e-mails too (a waiting one is then never sent).
create or replace function public.rejection_email_on_applicant_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(old.candidate_email));
begin
  if not exists (select 1 from public.applicants a where a.flow_id = old.flow_id and lower(btrim(a.candidate_email)) = v_email and a.id <> old.id) then
    delete from public.rejection_emails where flow_id = old.flow_id and candidate_email = v_email;
  end if;
  return null;
end;
$$;
revoke all on function public.rejection_email_on_applicant_deleted() from public, anon, authenticated;

create trigger applicants_rejection_email_deleted
after delete on public.applicants
for each row execute function public.rejection_email_on_applicant_deleted();

-- ---------------------------------------------------------------------------------------------------------------
-- 4. What the app calls
-- The switch and the text of a company (people who manage companies). p_reset_body = true goes back to the default text.
-- Turning it off cancels what was waiting.
create or replace function public.set_company_rejection_email(p_company_id uuid, p_enabled boolean, p_body text, p_reset_body boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace uuid;
  v_body text := nullif(btrim(regexp_replace(coalesce(p_body, ''), E'\r\n?', E'\n', 'g')), '');
  v_row public.company_rejection_settings;
begin
  select c.workspace_id into v_workspace from public.workspace_companies c where c.id = p_company_id;
  if v_workspace is null or not public.workspace_user_has_permission(v_workspace, 'companies') then
    raise exception 'You do not have permission to change this company.' using errcode = '42501';
  end if;
  if exists (select 1 from public.workspace_deletion_schedules d where d.workspace_id = v_workspace) then
    raise exception 'This workspace is scheduled for deletion.' using errcode = '42501';
  end if;
  if v_body is not null and char_length(v_body) > 5000 then
    raise exception 'The text is too long (5000 characters at most).' using errcode = '22023';
  end if;
  insert into public.company_rejection_settings as s (company_id, workspace_id, enabled, custom_body, updated_by)
  values (p_company_id, v_workspace, coalesce(p_enabled, false), case when p_reset_body then null else v_body end, auth.uid())
  on conflict (company_id) do update
     set enabled = coalesce(p_enabled, false),
         custom_body = case when p_reset_body then null when p_body is null then s.custom_body else v_body end,
         updated_by = auth.uid()
  returning * into v_row;
  if not v_row.enabled then
    update public.rejection_emails r set state = 'cancelled', cancel_reason = 'turned_off', cancelled_by = auth.uid(), cancelled_at = now(), lease_until = null
     where r.company_id = p_company_id and r.state = 'pending';
  end if;
  return jsonb_build_object('companyId', v_row.company_id, 'enabled', v_row.enabled, 'customBody', v_row.custom_body, 'updatedAt', v_row.updated_at);
end;
$$;
revoke all on function public.set_company_rejection_email(uuid, boolean, text, boolean) from public, anon;
grant execute on function public.set_company_rejection_email(uuid, boolean, text, boolean) to authenticated, service_role;

-- Cancels waiting e-mails (people who review candidates). Returns how many were cancelled.
create or replace function public.cancel_rejection_emails(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_ids is null or cardinality(p_ids) = 0 then return 0; end if;
  if cardinality(p_ids) > 1000 then raise exception 'Too many at once.' using errcode = '22023'; end if;
  update public.rejection_emails r set state = 'cancelled', cancel_reason = 'team', cancelled_by = auth.uid(), cancelled_at = now(), lease_until = null
   where r.id = any(p_ids) and r.state = 'pending'
     and public.workspace_user_has_permission(r.workspace_id, 'applicants');
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.cancel_rejection_emails(uuid[]) from public, anon;
grant execute on function public.cancel_rejection_emails(uuid[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. The worker: every minute the function is woken only when an e-mail is due.
create or replace function public.rejection_email_work_pending()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.rejection_emails r
                  where r.state = 'pending' and r.next_at <= now() and (r.lease_until is null or r.lease_until < now()))
$$;
revoke all on function public.rejection_email_work_pending() from public, anon, authenticated;
grant execute on function public.rejection_email_work_pending() to service_role;

create or replace function public.rejection_email_kick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
begin
  select value into v_url from public.candidate_interview_settings where key = 'rejection_email_worker_url';
  if v_url is null or v_url = '' then return; end if;
  if not public.rejection_email_work_pending() then return; end if;
  perform net.http_post(url := v_url, headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"action": "tick"}'::jsonb);
end;
$$;
revoke all on function public.rejection_email_kick() from public, anon, authenticated;
grant execute on function public.rejection_email_kick() to service_role;

select cron.schedule('rejection-email-tick', '* * * * *', $$select public.rejection_email_kick()$$);
