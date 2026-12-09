-- The notifications page ("All notifications") also lists the finished culture fit tests and behavioral profiles (owner, 2026-12-09: they
-- reached the bell but were missing from the page and its history). Same people and same rules as their bell notices
-- (get_culture_test_notices, get_behavior_test_notices): completed tests of the last 30 days, the job's responsible people (or everyone with
-- access to the candidates when nobody is named), only what happened after the person joined; "seen" = that very notice was opened.
--  * get_notification_history: same signature and columns; two new kinds, 'culture_test' (impression = the fit level: high, medium, low) and
--    'behavior_test' (state = 'reused' when the candidate reused their saved profile). Everything else is unchanged.
-- Undo: re-run the get_notification_history of 20261125120000_interview_starting_soon.sql.

create or replace function public.get_notification_history(p_workspace_id uuid, p_utc_offset_minutes integer default 0)
 returns table(kind text, event_at timestamp with time zone, seen boolean, flow_id uuid, job_title text, company_name text, candidate_name text, candidate_email text, new_count integer, author_name text, impression text, ref_id uuid, state text)
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
#variable_conflict use_column
declare
  v_since timestamptz := now() - interval '30 days';
  v_offset interval := make_interval(mins => greatest(-840, least(840, coalesce(p_utc_offset_minutes, 0))));
  v_joined timestamptz;
begin
  if auth.uid() is null or not public.workspace_user_has_permission(p_workspace_id, 'applicants') then
    raise exception 'You do not have access to applicants in this workspace.' using errcode = '42501';
  end if;
  select coalesce((select m.created_at from public.workspace_members m where m.workspace_id = p_workspace_id and m.user_id = auth.uid()), '-infinity'::timestamptz)
    into v_joined;

  return query
  with mine as (
    select f.id as fid, f.job_title as title, coalesce(wc.name, w.name) as company,
      greatest(f.created_at, timestamptz '2026-10-18 12:30:00+00', v_joined) as base,
      coalesce(s.seen_at, '-infinity'::timestamptz) as seen_until
    from public.application_flows f
    join public.workspaces w on w.id = f.workspace_id
    left join public.workspace_companies wc on wc.id = f.company_id
    left join public.flow_notification_state s on s.flow_id = f.id and s.user_id = auth.uid()
    where f.workspace_id = p_workspace_id
      and (cardinality(f.responsible_user_ids) = 0 or auth.uid() = any (f.responsible_user_ids))
  ),
  cand as (
    select a.flow_id as fid,
      min(a.submitted_at) as first_at,
      (array_agg(a.status order by a.submitted_at desc))[1] as current_status,
      (array_agg(a.auto_fail_reason order by a.submitted_at))[1] as first_fail
    from public.applicants a
    join mine on mine.fid = a.flow_id
    group by a.flow_id, lower(btrim(a.candidate_email))
  ),
  new_candidates as (
    select 'new_candidates'::text as kind, max(cand.first_at) as event_at, bool_and(cand.first_at <= mine.seen_until) as seen,
      mine.fid as flow_id, mine.title as job_title, mine.company as company_name,
      null::text as candidate_name, null::text as candidate_email, count(*)::integer as new_count,
      null::text as author_name, null::text as impression, null::uuid as ref_id, null::text as state
    from cand
    join mine on mine.fid = cand.fid
    where cand.first_at > mine.base and cand.first_at >= v_since
      and cand.current_status = 'new' and cand.first_fail is null
    group by mine.fid, mine.title, mine.company, date_trunc('day', (cand.first_at at time zone 'UTC') + v_offset)
  ),
  mentions as (
    select 'mention'::text, c.created_at, (m.seen_at is not null), c.flow_id, f.job_title, null::text,
      coalesce((select a.candidate_name from public.applicants a where a.flow_id = c.flow_id and lower(btrim(a.candidate_email)) = c.candidate_email order by a.submitted_at desc limit 1), c.candidate_email),
      c.candidate_email, null::integer, c.author_name, null::text, c.id, null::text
    from public.applicant_comment_mentions m
    join public.applicant_comments c on c.id = m.comment_id
    join public.application_flows f on f.id = c.flow_id
    where m.user_id = auth.uid() and c.workspace_id = p_workspace_id and c.created_at >= v_since
  ),
  interviews as (
    select 'ai_interview'::text, i.notice_at,
      exists (select 1 from public.ai_interview_notice_seen s where s.ai_interview_id = i.id and s.user_id = auth.uid()),
      i.flow_id, f.job_title, coalesce(wc.name, w.name),
      coalesce((select a.candidate_name from public.applicants a where a.id = i.applicant_id), i.candidate_email),
      i.candidate_email, null::integer, null::text, i.impression, i.id, null::text
    from public.ai_interviews i
    join public.application_flows f on f.id = i.flow_id
    join public.workspaces w on w.id = i.workspace_id
    left join public.workspace_companies wc on wc.id = f.company_id
    where i.workspace_id = p_workspace_id
      and i.state = 'completed'
      and i.notice_at is not null
      and (cardinality(f.responsible_user_ids) = 0 or auth.uid() = any (f.responsible_user_ids))
      and i.notice_at > v_joined
      and i.notice_at >= v_since
  ),
  assigned as (
    select 'candidate_interview'::text, a.assigned_at, (a.seen_at is not null),
      i.flow_id, f.job_title, coalesce(wc.name, w.name),
      coalesce((select ap.candidate_name from public.applicants ap where ap.id = i.applicant_id), i.candidate_email),
      i.candidate_email, null::integer, null::text, null::text, i.id, 'responsible_added'::text
    from public.candidate_interview_assignments a
    join public.candidate_interviews i on i.id = a.interview_id
    join public.application_flows f on f.id = i.flow_id
    join public.workspaces w on w.id = i.workspace_id
    left join public.workspace_companies wc on wc.id = f.company_id
    where a.user_id = auth.uid() and i.workspace_id = p_workspace_id
      and i.state not in ('cancelled', 'finished')
      and auth.uid() = any (i.responsible_user_ids)
      and a.assigned_at > v_joined
      and a.assigned_at >= v_since
  ),
  human_interviews as (
    select 'candidate_interview'::text, i.notice_at,
      exists (select 1 from public.candidate_interview_notice_seen s where s.interview_id = i.id and s.user_id = auth.uid() and s.notice_at = i.notice_at),
      i.flow_id, f.job_title, coalesce(wc.name, w.name),
      coalesce((select a.candidate_name from public.applicants a where a.id = i.applicant_id), i.candidate_email),
      i.candidate_email, null::integer, null::text, null::text, i.id, coalesce(i.notice_reason, i.state)
    from public.candidate_interviews i
    join public.application_flows f on f.id = i.flow_id
    join public.workspaces w on w.id = i.workspace_id
    left join public.workspace_companies wc on wc.id = f.company_id
    where i.workspace_id = p_workspace_id
      and i.state in ('confirmed', 'declined', 'reschedule_requested')
      and i.notice_at is not null
      and (case when cardinality(i.responsible_user_ids) > 0 then auth.uid() = any (i.responsible_user_ids)
                else (cardinality(f.responsible_user_ids) = 0 or auth.uid() = any (f.responsible_user_ids)) end)
      and i.notice_at > v_joined
      and i.notice_at >= v_since
  ),
  culture as (
    select 'culture_test'::text, c.notice_at,
      exists (select 1 from public.culture_test_notice_seen s where s.test_id = c.id and s.user_id = auth.uid() and s.notice_at = c.notice_at),
      c.flow_id, f.job_title, coalesce(wc.name, w.name),
      coalesce((select a.candidate_name from public.applicants a where a.id = c.applicant_id), c.candidate_email),
      c.candidate_email, null::integer, null::text, c.fit_level, c.id, null::text
    from public.culture_tests c
    join public.application_flows f on f.id = c.flow_id
    join public.workspaces w on w.id = c.workspace_id
    left join public.workspace_companies wc on wc.id = f.company_id
    where c.workspace_id = p_workspace_id
      and c.state = 'completed'
      and c.notice_at is not null
      and (cardinality(f.responsible_user_ids) = 0 or auth.uid() = any (f.responsible_user_ids))
      and c.notice_at > v_joined
      and c.notice_at >= v_since
  ),
  behavior as (
    select 'behavior_test'::text, b.notice_at,
      exists (select 1 from public.behavior_test_notice_seen s where s.test_id = b.id and s.user_id = auth.uid() and s.notice_at = b.notice_at),
      b.flow_id, f.job_title, coalesce(wc.name, w.name),
      coalesce((select a.candidate_name from public.applicants a where a.id = b.applicant_id), b.candidate_email),
      b.candidate_email, null::integer, null::text, null::text, b.id,
      case when b.reused_from_completed_at is not null then 'reused' else null end::text
    from public.behavior_tests b
    join public.application_flows f on f.id = b.flow_id
    join public.workspaces w on w.id = b.workspace_id
    left join public.workspace_companies wc on wc.id = f.company_id
    where b.workspace_id = p_workspace_id
      and b.state = 'completed'
      and b.notice_at is not null
      and (cardinality(f.responsible_user_ids) = 0 or auth.uid() = any (f.responsible_user_ids))
      and b.notice_at > v_joined
      and b.notice_at >= v_since
  )
  select * from (
    select * from new_candidates
    union all select * from mentions
    union all select * from interviews
    union all select * from human_interviews
    union all select * from assigned
    union all select * from culture
    union all select * from behavior
  ) all_items
  order by all_items.event_at desc
  limit 500;
end;
$function$;

revoke all on function public.get_notification_history(uuid, integer) from public, anon, authenticated;
grant execute on function public.get_notification_history(uuid, integer) to authenticated, service_role;
