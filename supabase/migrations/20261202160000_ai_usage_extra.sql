-- AI credits, Phase 6: the usage history (owner, My Plan, "View usage") also shows the pay-as-you-go extra.
--  * every row gets 'extraCredits': the part of that use that went past the plan credits (uses are taken in time order against the credit limit of the period);
--  * 'extra' = the charges of the period (date, kind, credits, amount, status) plus the totals: charged (paid), still to charge, forgiven (rest under the minimum charge).
-- Same rules as before: owner only, running period only, never a candidate name outside the owner's own screen. To undo: restore get_ai_usage_history
-- from 20261130220000_ai_usage_job_title.sql.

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
