-- Google Jobs (plano-google-vagas.md, sections 4 and 5; owner decisions 2026-12-18).
-- A job can be listed on Google Jobs (application_flows.google_jobs, a publication setting like the career page: it never counts as an
-- unpublished change and needs an active plan to turn on). Jobs published before this migration stay OFF and nothing turns them on.
-- Google learns about the listed jobs in two ways: the job page carries the JobPosting data, and the `google-jobs` function
-- (every 5 minutes) compares the jobs that SHOULD be on Google with the ones it already announced and tells the Indexing API
-- "updated" or "deleted". Comparing both lists covers every way a job stops being open (unpublished, Google turned off, closing
-- date passed, plan ended, workspace scheduled for deletion, job or workspace deleted) without a trigger in each of those places.
-- Undo: select cron.unschedule('google-jobs-tick'); drop table public.google_job_notices, public.google_job_index;
--   drop functions google_jobs_desired, google_jobs_due, google_jobs_record, google_jobs_sitemap, google_jobs_kick;
--   restore set_flow_updated_at, application_flow_publication_guard and get_published_flow from 20261218100000/20261218110000;
--   alter table public.application_flows drop column google_jobs; delete the setting google_jobs_worker_url.

alter table public.application_flows
  add column if not exists google_jobs boolean not null default false;

-- google_jobs is a publication setting: it does not move updated_at (the "unpublished changes" notice).
create or replace function public.set_flow_updated_at()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if (to_jsonb(new) - 'responsible_user_ids' - 'interview_questions' - 'interview_language' - 'interview_language_manual' - 'resume_requirements' - 'resume_weights_manual' - 'closes_at' - 'career_page' - 'google_jobs' - 'updated_at' - 'flow_data') = (to_jsonb(old) - 'responsible_user_ids' - 'interview_questions' - 'interview_language' - 'interview_language_manual' - 'resume_requirements' - 'resume_weights_manual' - 'closes_at' - 'career_page' - 'google_jobs' - 'updated_at' - 'flow_data')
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

-- Same rules as before, plus: turning Google Jobs ON needs an active plan (like the career page).
create or replace function public.application_flow_publication_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if new.closes_at is not null and (tg_op = 'INSERT' or new.closes_at is distinct from old.closes_at) then
    if new.closes_at <= now() then
      raise exception 'Choose a closing date in the future.' using errcode = '23514';
    end if;
    if new.closes_at > now() + interval '2 years' then
      raise exception 'Choose a closing date within the next two years.' using errcode = '23514';
    end if;
  end if;
  if new.career_page and (tg_op = 'INSERT' or not old.career_page)
     and not public.workspace_has_active_subscription(new.workspace_id) then
    raise exception 'An active subscription is required to list jobs on the career page.' using errcode = '42501';
  end if;
  if new.google_jobs and (tg_op = 'INSERT' or not old.google_jobs)
     and not public.workspace_has_active_subscription(new.workspace_id) then
    raise exception 'An active subscription is required to list jobs on Google.' using errcode = '42501';
  end if;
  return new;
end;
$function$;

drop trigger if exists application_flows_publication_guard on public.application_flows;
create trigger application_flows_publication_guard
  before insert or update of closes_at, career_page, google_jobs on public.application_flows
  for each row execute function public.application_flow_publication_guard();

-- The job page also learns whether it is on Google (and when it was published), to add the Google data or a "noindex".
-- googleJobs is false for a closed job. Same function as before otherwise.
create or replace function public.get_published_flow(p_token uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select (case
    when jsonb_typeof(pf.snapshot -> 'nodes') = 'array' then
      jsonb_set(
        pf.snapshot,
        '{nodes}',
        coalesce(
          (select jsonb_agg(
             case when jsonb_typeof(n.node) = 'object' then ((n.node - 'autoFailOptions') - 'autoFailBelow') - 'autoFailAbove' else n.node end
             order by n.ord)
           from jsonb_array_elements(pf.snapshot -> 'nodes') with ordinality as n(node, ord)),
          '[]'::jsonb
        )
      )
    else pf.snapshot
  end) || jsonb_build_object('jobLanguage', f.interview_language, 'brandColor', c.primary_color,
                             'closesAt', f.closes_at, 'closed', (f.closes_at is not null and f.closes_at <= now()),
                             'careerSlug', case when f.career_page and c.career_enabled then c.career_slug end,
                             'googleJobs', (f.google_jobs and (f.closes_at is null or f.closes_at > now())),
                             'publishedAt', coalesce(f.published_at, pf.created_at))
  from public.published_flows pf
  join public.application_flows f
    on f.id = pf.flow_id
   and f.workspace_id = pf.workspace_id
  left join public.workspace_companies c
    on c.id = f.company_id
   and c.workspace_id = f.workspace_id
  where pf.id = p_token
    and f.publication_status = 'published'
    and f.active_published_flow_id = pf.id
    and public.flow_data_is_valid(f.flow_data)
    and public.workspace_has_active_subscription(pf.workspace_id)
    and not public.workspace_is_frozen(pf.workspace_id)
  limit 1;
$function$;

-- One row per job link Google was (or is being) told about. No foreign keys on purpose: when the job or the workspace is deleted the
-- row stays, so the "deleted" notice still goes out. Only the service role touches it. A removed row is cleaned up after 30 days.
create table public.google_job_index (
  published_flow_id uuid primary key,
  workspace_id uuid not null,
  state text not null default 'new' check (state in ('new', 'listed', 'removed')),
  version text,
  attempts integer not null default 0,
  next_at timestamptz not null default now(),
  lease_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index google_job_index_due_idx on public.google_job_index (next_at);
alter table public.google_job_index enable row level security;
revoke all on public.google_job_index from public, anon, authenticated;
grant all on public.google_job_index to service_role;

-- What was sent (or, without the Google key, what WOULD have been sent: result 'dry_run'). Also the daily quota count. Kept 30 days.
create table public.google_job_notices (
  id bigint generated always as identity primary key,
  published_flow_id uuid not null,
  action text not null check (action in ('URL_UPDATED', 'URL_DELETED')),
  result text not null check (result in ('ok', 'dry_run', 'error')),
  detail text,
  created_at timestamptz not null default now()
);
create index google_job_notices_created_idx on public.google_job_notices (created_at);
alter table public.google_job_notices enable row level security;
revoke all on public.google_job_notices from public, anon, authenticated;
grant all on public.google_job_notices to service_role;

-- The job links that SHOULD be on Google: the same rules as the job page (get_published_flow), plus Google on and not closed.
-- version changes when the published form changes (published_at) or the closing date changes, so Google is told again.
create or replace function public.google_jobs_desired()
returns table (published_flow_id uuid, workspace_id uuid, version text, lastmod timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select pf.id, pf.workspace_id,
         md5(coalesce(f.published_at, pf.created_at)::text || '|' || coalesce(f.closes_at::text, '')),
         coalesce(f.published_at, pf.created_at)
  from public.application_flows f
  join public.published_flows pf on pf.id = f.active_published_flow_id and pf.flow_id = f.id and pf.workspace_id = f.workspace_id
  where f.publication_status = 'published'
    and f.google_jobs
    and (f.closes_at is null or f.closes_at > now())
    and public.flow_data_is_valid(f.flow_data)
    and public.workspace_has_active_subscription(f.workspace_id)
    and not public.workspace_is_frozen(f.workspace_id);
$$;

-- The notices due now, at most p_limit and never more than the daily quota left (Google's default: 200 a day). Each returned row is
-- leased for 5 minutes so two runs never send the same notice. New desired links get a row first.
create or replace function public.google_jobs_due(p_limit integer default 50, p_daily_quota integer default 200)
returns table (published_flow_id uuid, action text, version text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_left integer;
begin
  -- Housekeeping: removed links after 30 days, notices after 30 days.
  delete from public.google_job_index i where i.state = 'removed' and i.updated_at < now() - interval '30 days';
  delete from public.google_job_notices n where n.created_at < now() - interval '30 days';

  insert into public.google_job_index (published_flow_id, workspace_id)
  select d.published_flow_id, d.workspace_id from public.google_jobs_desired() d
  on conflict (published_flow_id) do nothing;

  select greatest(0, coalesce(p_daily_quota, 200) - count(*)) into v_left
  from public.google_job_notices n where n.result = 'ok' and n.created_at > now() - interval '24 hours';

  return query
  with desired as (select d.published_flow_id, d.version from public.google_jobs_desired() d),
  due as (
    select i.published_flow_id,
           case when d.published_flow_id is not null then 'URL_UPDATED' else 'URL_DELETED' end as action,
           d.version
    from public.google_job_index i
    left join desired d on d.published_flow_id = i.published_flow_id
    where i.next_at <= now()
      and (i.lease_until is null or i.lease_until < now())
      and ((d.published_flow_id is not null and (i.state <> 'listed' or i.version is distinct from d.version))
           or (d.published_flow_id is null and i.state = 'listed'))
    order by i.next_at
    limit least(greatest(coalesce(p_limit, 50), 0), v_left)
    for update of i skip locked
  ),
  leased as (
    update public.google_job_index i set lease_until = now() + interval '5 minutes'
    from due where i.published_flow_id = due.published_flow_id
    returning i.published_flow_id
  )
  select due.published_flow_id, due.action, due.version from due join leased using (published_flow_id);

  -- A link that left before Google was ever told about it needs no notice: forget it.
  delete from public.google_job_index i
  where i.state = 'new' and not exists (select 1 from public.google_jobs_desired() d where d.published_flow_id = i.published_flow_id);
end;
$$;

-- The result of one notice. ok / dry_run: the row now says what Google knows. error: try again later (5 min, 10, 20, ... up to 1 day).
create or replace function public.google_jobs_record(p_published_flow_id uuid, p_action text, p_version text, p_result text, p_detail text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_action not in ('URL_UPDATED', 'URL_DELETED') or p_result not in ('ok', 'dry_run', 'error') then
    raise exception 'Invalid Google Jobs notice.' using errcode = '22023';
  end if;
  insert into public.google_job_notices (published_flow_id, action, result, detail)
  values (p_published_flow_id, p_action, p_result, left(p_detail, 500));
  if p_result = 'error' then
    update public.google_job_index
    set attempts = attempts + 1,
        next_at = now() + least(interval '5 minutes' * power(2, least(attempts, 9)), interval '1 day'),
        lease_until = null, last_error = left(p_detail, 500), updated_at = now()
    where published_flow_id = p_published_flow_id;
  else
    update public.google_job_index
    set state = case when p_action = 'URL_UPDATED' then 'listed' else 'removed' end,
        version = case when p_action = 'URL_UPDATED' then p_version else version end,
        attempts = 0, next_at = now(), lease_until = null, last_error = null, updated_at = now()
    where published_flow_id = p_published_flow_id;
  end if;
end;
$$;

-- The sitemap: only the job id and the date of the last change. Nothing about the company, the job or the workspace.
create or replace function public.google_jobs_sitemap()
returns table (published_flow_id uuid, lastmod timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select d.published_flow_id, d.lastmod from public.google_jobs_desired() d order by d.lastmod desc limit 50000;
$$;

-- Wakes the worker every 5 minutes (its address is a setting, like the other queues; empty = nothing happens).
create or replace function public.google_jobs_kick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
begin
  select value into v_url from public.candidate_interview_settings where key = 'google_jobs_worker_url';
  if v_url is null or v_url = '' then return; end if;
  perform net.http_post(url := v_url, headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"action": "tick"}'::jsonb);
end;
$$;

revoke all on function public.google_jobs_desired() from public, anon, authenticated;
revoke all on function public.google_jobs_due(integer, integer) from public, anon, authenticated;
revoke all on function public.google_jobs_record(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.google_jobs_sitemap() from public, anon, authenticated;
revoke all on function public.google_jobs_kick() from public, anon, authenticated;
grant execute on function public.google_jobs_desired() to service_role;
grant execute on function public.google_jobs_due(integer, integer) to service_role;
grant execute on function public.google_jobs_record(uuid, text, text, text, text) to service_role;
grant execute on function public.google_jobs_sitemap() to service_role;
grant execute on function public.google_jobs_kick() to service_role;

select cron.schedule('google-jobs-tick', '*/5 * * * *', $$select public.google_jobs_kick()$$);
