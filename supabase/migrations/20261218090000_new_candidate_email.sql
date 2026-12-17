-- E-mail to the team when new candidates arrive (owner decisions 2026-12-17).
--
-- Each person chooses, per workspace, in the Notifications page ("Configure notifications"):
--   daily    (default)  one summary at 8 AM in the person's time zone, covering what arrived since the last e-mail (at most 24 hours);
--                       nothing is sent on a day without new candidates;
--   instant             what arrives is grouped: the e-mail goes out once the oldest candidate not yet e-mailed has waited 15 minutes;
--   off                 nothing.
-- The candidates are exactly the ones of the bell (get_flow_notifications): people with the Candidates permission, only the jobs they are
-- responsible for (all jobs when a job is set to "All"), a candidate counts once by the date of the first application (repeat
-- applications are not new candidates), candidates in Failed do not count, and nothing from before the person joined or the job existed.
-- Nothing is sent for a workspace scheduled for deletion or to someone who lost access (e.g. team members when the plan ends).
-- The e-mail has no link to change or turn it off (owner decision); it is changed in the Notifications page.
--
-- The browser never reads or writes the tables: it uses get_/set_new_candidate_email_setting. The worker (edge function
-- new-candidate-email, woken every 5 minutes) uses new_candidate_email_due / new_candidate_email_done with the service role.
-- The person's time zone (profiles.time_zone) is sent by the browser (set_my_time_zone); without one, America/Sao_Paulo is used.
--
-- Undo: select cron.unschedule('new-candidate-email-tick'); drop table public.new_candidate_email_settings; drop the functions
--   set_my_time_zone(text), get_new_candidate_email_setting(uuid), set_new_candidate_email_setting(uuid, text),
--   new_candidate_email_eligible(uuid, uuid), new_candidates_for_person(uuid, uuid, timestamptz, timestamptz),
--   new_candidate_email_due(integer), new_candidate_email_done(uuid, uuid, timestamptz, date, boolean), new_candidate_email_kick();
--   alter table public.profiles drop column time_zone;
--   delete from public.candidate_interview_settings where key = 'new_candidate_email_worker_url'.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. The person's time zone (IANA name, checked against the database's list)
alter table public.profiles add column if not exists time_zone text;
alter table public.profiles drop constraint if exists profiles_time_zone_length;
alter table public.profiles add constraint profiles_time_zone_length check (time_zone is null or char_length(time_zone) between 1 and 64);

create or replace function public.set_my_time_zone(p_time_zone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Please sign in again to continue.' using errcode = '42501'; end if;
  if p_time_zone is null or char_length(p_time_zone) > 64 or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_time_zone) then
    return; -- an unknown name is ignored: the default stays
  end if;
  update public.profiles set time_zone = p_time_zone where user_id = auth.uid() and time_zone is distinct from p_time_zone;
end;
$$;
revoke all on function public.set_my_time_zone(text) from public, anon, authenticated;
grant execute on function public.set_my_time_zone(text) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. The choice and the progress of each person in each workspace (a row is created by the worker, or when the person saves a choice)
create table public.new_candidate_email_settings (
  user_id uuid not null references auth.users (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  mode text not null default 'daily' check (mode in ('daily', 'instant', 'off')),
  covered_until timestamptz not null default now(),   -- candidates up to here were already e-mailed (or skipped)
  last_daily_on date,                                 -- the person's calendar day of the last daily summary
  lease_until timestamptz,
  failures integer not null default 0,
  next_try_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, workspace_id)
);
create index new_candidate_email_settings_workspace_idx on public.new_candidate_email_settings (workspace_id);
create trigger new_candidate_email_settings_set_updated_at before update on public.new_candidate_email_settings for each row execute function public.set_updated_at();
alter table public.new_candidate_email_settings enable row level security;
revoke all on public.new_candidate_email_settings from public, anon, authenticated;
grant all on public.new_candidate_email_settings to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Who may get the e-mail: the owner, or a member with the Candidates permission while the plan is active; never a frozen workspace.
create or replace function public.new_candidate_email_eligible(p_workspace_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not public.workspace_is_frozen(p_workspace_id) and (
    exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = p_user_id)
    or exists (select 1 from public.workspace_members m
                where m.workspace_id = p_workspace_id and m.user_id = p_user_id and m.can_applicants
                  and public.workspace_has_active_subscription(p_workspace_id)))
$$;
revoke all on function public.new_candidate_email_eligible(uuid, uuid) from public, anon, authenticated;
grant execute on function public.new_candidate_email_eligible(uuid, uuid) to service_role;

-- The new candidates of one person in one workspace whose FIRST application is in (p_since, p_until], per job (bell rules).
create or replace function public.new_candidates_for_person(p_workspace_id uuid, p_user_id uuid, p_since timestamptz, p_until timestamptz)
returns table (flow_id uuid, job_title text, company_name text, new_count integer, names text[], first_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select f.id as fid, f.job_title as title, f.company_name as company,
      greatest(p_since, f.created_at,
        coalesce((select m.created_at from public.workspace_members m where m.workspace_id = f.workspace_id and m.user_id = p_user_id), '-infinity'::timestamptz)) as since
    from public.application_flows f
    where f.workspace_id = p_workspace_id
      and (cardinality(f.responsible_user_ids) = 0 or p_user_id = any (f.responsible_user_ids))
  ),
  cand as (
    select a.flow_id as fid, min(a.submitted_at) as first_at,
      (array_agg(a.status order by a.submitted_at desc))[1] as current_status,
      (array_agg(a.candidate_name order by a.submitted_at desc))[1] as name
    from public.applicants a
    join mine on mine.fid = a.flow_id
    group by a.flow_id, lower(btrim(a.candidate_email))
  )
  select mine.fid, mine.title, mine.company, count(*)::integer,
    (array_agg(cand.name order by cand.first_at))[1:5],
    min(cand.first_at)
  from mine
  join cand on cand.fid = mine.fid
  where cand.first_at > mine.since and cand.first_at <= p_until and cand.current_status <> 'failed'
  group by mine.fid, mine.title, mine.company
  order by max(cand.first_at) desc
$$;
revoke all on function public.new_candidates_for_person(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.new_candidates_for_person(uuid, uuid, timestamptz, timestamptz) to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. The choice, for the signed-in person in one workspace (the Notifications page)
create or replace function public.get_new_candidate_email_setting(p_workspace_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.workspace_user_has_permission(p_workspace_id, 'applicants') then
    raise exception 'You do not have access to applicants in this workspace.' using errcode = '42501';
  end if;
  return coalesce((select s.mode from public.new_candidate_email_settings s where s.user_id = auth.uid() and s.workspace_id = p_workspace_id), 'daily');
end;
$$;
revoke all on function public.get_new_candidate_email_setting(uuid) from public, anon, authenticated;
grant execute on function public.get_new_candidate_email_setting(uuid) to authenticated;

create or replace function public.set_new_candidate_email_setting(p_workspace_id uuid, p_mode text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.workspace_user_has_permission(p_workspace_id, 'applicants') then
    raise exception 'You do not have access to applicants in this workspace.' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('daily', 'instant', 'off') then
    raise exception 'Choose how you want to be told about new candidates.' using errcode = '22023';
  end if;
  insert into public.new_candidate_email_settings (user_id, workspace_id, mode, covered_until)
  values (auth.uid(), p_workspace_id, p_mode, now())
  on conflict (user_id, workspace_id) do update
    set mode = excluded.mode,
        -- Turning it back on starts from now: candidates that arrived while it was off are not sent late.
        covered_until = case when public.new_candidate_email_settings.mode = 'off' and excluded.mode <> 'off' then now()
                             else public.new_candidate_email_settings.covered_until end,
        failures = 0, next_try_at = null;
  return p_mode;
end;
$$;
revoke all on function public.set_new_candidate_email_setting(uuid, text) from public, anon, authenticated;
grant execute on function public.set_new_candidate_email_setting(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. The worker: what is due now. Each row returned is leased for 5 minutes; the worker reports with new_candidate_email_done.
create or replace function public.new_candidate_email_due(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_out jsonb := '[]'::jsonb;
  r record;
  v_tz text;
  v_local timestamp;
  v_since timestamptz;
  v_jobs jsonb;
  v_oldest timestamptz;
  v_email text;
  v_language text;
  v_workspace text;
begin
  -- Everyone who may get the e-mail has a row (default: daily, starting now: nothing from before is sent).
  insert into public.new_candidate_email_settings (user_id, workspace_id)
  select w.owner_id, w.id from public.workspaces w
   where w.owner_id is not null and not public.workspace_is_frozen(w.id)
  union
  select m.user_id, m.workspace_id from public.workspace_members m
   where m.user_id is not null and m.can_applicants and not public.workspace_is_frozen(m.workspace_id)
     and public.workspace_has_active_subscription(m.workspace_id)
  on conflict (user_id, workspace_id) do nothing;

  for r in
    select s.*, p.time_zone, p.ui_language from public.new_candidate_email_settings s
    left join public.profiles p on p.user_id = s.user_id
     where s.mode <> 'off'
       and (s.lease_until is null or s.lease_until < v_now)
       and (s.next_try_at is null or s.next_try_at <= v_now)
     order by s.covered_until
  loop
    exit when jsonb_array_length(v_out) >= greatest(1, least(coalesce(p_limit, 50), 200));
    if not public.new_candidate_email_eligible(r.workspace_id, r.user_id) then continue; end if;
    v_tz := coalesce(nullif(r.time_zone, ''), 'America/Sao_Paulo');
    if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = v_tz) then v_tz := 'America/Sao_Paulo'; end if;
    v_local := v_now at time zone v_tz;
    v_since := greatest(r.covered_until, v_now - interval '24 hours');

    if r.mode = 'daily' then
      if v_local::time < time '08:00' or (r.last_daily_on is not null and r.last_daily_on >= v_local::date) then continue; end if;
    else
      select min(c.first_at) into v_oldest from public.new_candidates_for_person(r.workspace_id, r.user_id, v_since, v_now) c;
      if v_oldest is null or v_oldest > v_now - interval '15 minutes' then continue; end if;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object('flowId', c.flow_id, 'jobTitle', c.job_title, 'companyName', c.company_name,
                                                 'count', c.new_count, 'names', to_jsonb(c.names))), '[]'::jsonb)
      into v_jobs from public.new_candidates_for_person(r.workspace_id, r.user_id, v_since, v_now) c;

    if jsonb_array_length(v_jobs) = 0 then
      -- A day without new candidates: no e-mail; the day counts as done.
      update public.new_candidate_email_settings s
         set covered_until = v_now, last_daily_on = case when r.mode = 'daily' then v_local::date else s.last_daily_on end
       where s.user_id = r.user_id and s.workspace_id = r.workspace_id;
      continue;
    end if;

    select u.email into v_email from auth.users u where u.id = r.user_id;
    if v_email is null or v_email = '' then continue; end if;
    select w.name into v_workspace from public.workspaces w where w.id = r.workspace_id;
    v_language := r.ui_language;

    update public.new_candidate_email_settings s set lease_until = v_now + interval '5 minutes'
     where s.user_id = r.user_id and s.workspace_id = r.workspace_id;

    v_out := v_out || jsonb_build_object(
      'userId', r.user_id, 'workspaceId', r.workspace_id, 'workspaceName', v_workspace, 'mode', r.mode,
      'email', v_email, 'language', v_language, 'timeZone', v_tz,
      'until', v_now, 'localDate', case when r.mode = 'daily' then v_local::date else null end, 'jobs', v_jobs);
  end loop;
  return v_out;
end;
$$;
revoke all on function public.new_candidate_email_due(integer) from public, anon, authenticated;
grant execute on function public.new_candidate_email_due(integer) to service_role;

-- The worker's answer: sent (move forward) or failed (try again later; after 6 failures these candidates are given up).
create or replace function public.new_candidate_email_done(p_user_id uuid, p_workspace_id uuid, p_until timestamptz, p_local_date date, p_ok boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_ok then
    update public.new_candidate_email_settings s
       set covered_until = greatest(s.covered_until, p_until), last_daily_on = coalesce(p_local_date, s.last_daily_on),
           lease_until = null, failures = 0, next_try_at = null
     where s.user_id = p_user_id and s.workspace_id = p_workspace_id;
  else
    update public.new_candidate_email_settings s
       set lease_until = null,
           failures = case when s.failures + 1 >= 6 then 0 else s.failures + 1 end,
           covered_until = case when s.failures + 1 >= 6 then greatest(s.covered_until, p_until) else s.covered_until end,
           last_daily_on = case when s.failures + 1 >= 6 then coalesce(p_local_date, s.last_daily_on) else s.last_daily_on end,
           next_try_at = case when s.failures + 1 >= 6 then null else now() + make_interval(mins => least(60, (2 ^ (s.failures + 1))::integer * 5)) end
     where s.user_id = p_user_id and s.workspace_id = p_workspace_id;
  end if;
end;
$$;
revoke all on function public.new_candidate_email_done(uuid, uuid, timestamptz, date, boolean) from public, anon, authenticated;
grant execute on function public.new_candidate_email_done(uuid, uuid, timestamptz, date, boolean) to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 6. Every 5 minutes the database wakes the worker (its address is a setting, like the other queues).
create or replace function public.new_candidate_email_kick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
begin
  select value into v_url from public.candidate_interview_settings where key = 'new_candidate_email_worker_url';
  if v_url is null or v_url = '' then return; end if;
  perform net.http_post(url := v_url, headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"action": "tick"}'::jsonb);
end;
$$;
revoke all on function public.new_candidate_email_kick() from public, anon, authenticated;
grant execute on function public.new_candidate_email_kick() to service_role;

select cron.schedule('new-candidate-email-tick', '*/5 * * * *', $$select public.new_candidate_email_kick()$$);
