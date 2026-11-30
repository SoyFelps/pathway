-- AI credits: the owner can see where the credits of the running period went (My Plan, "View usage"; owner decision, 2026-11-30).
-- get_ai_usage_history(workspace): ONLY the owner of the workspace. Returns the running billing period and one row per thing that used AI in it,
-- newest first: a question written, an AI interview (its answers, evaluation and any redone evaluation added together), the transcription of a meeting
-- (all its pieces together) and its minutes. Each row has the date of the last use, the job and the candidate when they still exist (an erased candidate
-- or job leaves empty cells), and the credits spent (rounded to whole credits). Credits only: no dollar amounts, no tokens, no text of any interview.
-- Read only; nothing is written. Not for the Workspace page (the screen only offers it in My Plan, which only the owner opens).
-- To undo: drop function if exists public.get_ai_usage_history(uuid);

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
             coalesce(f.job_title, f2.job_title) as job_title,
             coalesce(a.candidate_name, a2.candidate_name, i.candidate_email, c.candidate_email) as candidate,
             round(u.cost / v_period.credit_nano_usd)::bigint as credits
        from (
          select max(x.occurred_at) as at, x.kind, x.key, sum(x.cost_nano_usd)::numeric as cost
            from (
              select e.occurred_at, e.cost_nano_usd,
                     case when e.feature in ('interview', 'interview_reevaluate') then 'interview' else e.feature end as kind,
                     case when e.feature = 'meeting_transcript'
                          then (select s.interview_id::text from public.meeting_audio_segments s where s.id::text = e.source_id)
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
    ) g;
  return jsonb_build_object('periodStart', v_period.period_start, 'periodEnd', v_period.period_end, 'rows', v_rows);
end;
$function$;
revoke all on function public.get_ai_usage_history(uuid) from public, anon;
grant execute on function public.get_ai_usage_history(uuid) to authenticated;
