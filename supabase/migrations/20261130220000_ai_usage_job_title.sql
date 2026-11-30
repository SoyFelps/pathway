-- AI credits usage history: the NAME of the job stays in the history even after the job is deleted (owner decision, 2026-11-30: the owner still wants to know
-- where the credits went). The ledger keeps a short snapshot of the job title (ai_usage_events.job_title, at most 120 characters; the title only, never the
-- description, the questions or anything about a candidate). It is filled when the use is recorded (a trigger finds the job of the interview, of the meeting piece
-- or of the minutes; questions get it from ai_set_usage_flow) and, once, for the rows that already exist while their job still exists.
-- The history shows the current title of the job when it still exists and the snapshot when it does not. The candidate's NAME is not kept: it belongs to the candidate
-- and goes away when the candidate is erased (privacy), so an erased candidate leaves an empty Candidate cell but the job stays.
-- To undo: restore ai_set_usage_flow and get_ai_usage_history from 20261130210000_ai_usage_question_job.sql; drop trigger ai_usage_events_job_title on public.ai_usage_events;
--   drop function public.ai_usage_fill_job_title(); alter table public.ai_usage_events drop column job_title;

alter table public.ai_usage_events add column if not exists job_title text check (job_title is null or char_length(job_title) <= 120);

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
  if new.job_title is null then
    new.job_title := public.ai_usage_job_title_of(new.feature, new.source_id);
  end if;
  return new;
end;
$function$;
revoke all on function public.ai_usage_fill_job_title() from public, anon, authenticated;
grant execute on function public.ai_usage_fill_job_title() to service_role;

drop trigger if exists ai_usage_events_job_title on public.ai_usage_events;
create trigger ai_usage_events_job_title
  before insert on public.ai_usage_events
  for each row execute function public.ai_usage_fill_job_title();

-- the rows that already exist, while their job still exists
update public.ai_usage_events e set job_title = public.ai_usage_job_title_of(e.feature, e.source_id) where e.job_title is null and e.feature <> 'question';
update public.ai_usage_events e set job_title = left(f.job_title, 120) from public.application_flows f where e.job_title is null and e.feature = 'question' and f.id = e.flow_id;

create or replace function public.ai_set_usage_flow(p_workspace_id uuid, p_source_id text, p_flow_id uuid)
returns void
language sql
security definer
set search_path to ''
as $function$
  update public.ai_usage_events e set flow_id = p_flow_id, job_title = (select left(f.job_title, 120) from public.application_flows f where f.id = p_flow_id)
   where e.workspace_id = p_workspace_id and e.feature = 'question' and e.source_id = p_source_id
     and exists (select 1 from public.application_flows f where f.id = p_flow_id and f.workspace_id = p_workspace_id)
$function$;
revoke all on function public.ai_set_usage_flow(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.ai_set_usage_flow(uuid, text, uuid) to service_role;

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
begin
  if auth.uid() is null or not exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = auth.uid()) then
    raise exception 'Only the owner of the workspace can see the AI usage history.' using errcode = '42501';
  end if;
  select * into v_period from public.workspace_ai_periods p
   where p.workspace_id = p_workspace_id and p.period_start <= now() and p.period_end > now()
   order by p.period_start desc limit 1;
  if v_period.period_start is null then
    return jsonb_build_object('periodStart', null, 'periodEnd', null, 'rows', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'at', g.at, 'kind', g.kind, 'jobTitle', g.job_title, 'candidate', g.candidate, 'credits', g.credits
         ) order by g.at desc), '[]'::jsonb)
    into v_rows
    from (
      select u.at, u.kind,
             coalesce(f.job_title, f2.job_title, f3.job_title, u.job_title) as job_title,
             coalesce(a.candidate_name, a2.candidate_name, i.candidate_email, c.candidate_email) as candidate,
             round(u.cost / v_period.credit_nano_usd)::bigint as credits
        from (
          select max(x.occurred_at) as at, x.kind, x.key, sum(x.cost_nano_usd)::numeric as cost,
                 (array_agg(x.flow_id) filter (where x.flow_id is not null))[1] as flow_id,
                 max(x.job_title) as job_title
            from (
              select e.occurred_at, e.cost_nano_usd, e.flow_id, e.job_title,
                     case when e.feature in ('interview', 'interview_reevaluate') then 'interview' else e.feature end as kind,
                     case when e.feature = 'meeting_transcript'
                          then coalesce((select s.interview_id::text from public.meeting_audio_segments s where s.id::text = e.source_id), 'erased:' || coalesce(e.job_title, ''))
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
        left join public.application_flows f3 on u.kind = 'question' and f3.id = u.flow_id
    ) g;
  return jsonb_build_object('periodStart', v_period.period_start, 'periodEnd', v_period.period_end, 'rows', v_rows);
end;
$function$;
revoke all on function public.get_ai_usage_history(uuid) from public, anon;
grant execute on function public.get_ai_usage_history(uuid) to authenticated;
