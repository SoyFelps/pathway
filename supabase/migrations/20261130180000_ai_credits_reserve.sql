-- AI credits, reserved credits (plano-creditos-ia.md, owner decision 2026-11-30).
-- What is already created keeps its AI: an AI interview that was SENT, or a human interview created with the transcription or the minutes on, may use AI even if the
-- credits run out later. To stop abuse, every such interview RESERVES an average cost until it is over, and NEW interviews (or minutes) are allowed only while
-- used + reserved + the average of the new one still fits the period's limit. Nothing is stored for the reserve: it is counted from the state of the interviews,
-- so cancelling, finishing, erasing or letting one expire frees it by itself.
--  * ai_reserve_estimates: the average cost of one AI interview and of one meeting with transcription/minutes, in nano-dollars, by start date (Google's prices double on 2027-01-01).
--  * ai_reserved_nano_usd(workspace): the reserved total. AI interviews sent and not over ('invited', 'in_progress'); human interviews waiting or confirmed with
--    transcription or minutes on, until 2 hours after the start time (owner decision).
--  * ai_credit_status also returns reserved, reservedPercent, free, and why each feature is blocked (blockedBy: ai_disabled, no_credits, credits_reserved).
--    canUse.questions needs free > 0; canUse.interviews and canUse.meetings need free >= the average of one.
--  * ai_interviews.blocked_reason accepts 'credits_reserved' (the rest of the credits is reserved for interviews already created).
-- To undo: restore ai_credit_status and the blocked_reason check from 20261130160000_ai_credits_limits.sql; drop function public.ai_reserved_nano_usd(uuid), public.ai_reserve_estimate_nano_usd(text); drop table public.ai_reserve_estimates.

create table if not exists public.ai_reserve_estimates (
  kind text not null check (kind in ('interview', 'meeting')),
  valid_from date not null,
  nano_usd bigint not null check (nano_usd > 0),
  note text,
  primary key (kind, valid_from)
);
alter table public.ai_reserve_estimates enable row level security;
revoke all on public.ai_reserve_estimates from public, anon, authenticated;
grant all on public.ai_reserve_estimates to service_role;
comment on table public.ai_reserve_estimates is 'Average AI cost of one AI interview and of one Nellio meeting with transcription/minutes, in nano-dollars, by start date. Used only to reserve credits for interviews already created.';
insert into public.ai_reserve_estimates (kind, valid_from, nano_usd, note) values
  ('interview', '2000-01-01', 12000000, 'US$0.012; measured on staging 2026-11-30: 8 to 9.6 million per interview, with margin'),
  ('interview', '2027-01-01', 24000000, 'Google prices double on 2027-01-01'),
  ('meeting', '2000-01-01', 20000000, 'US$0.02; measured on staging 2026-11-30: transcript about 2.3 million plus minutes 5 to 15 million, with margin'),
  ('meeting', '2027-01-01', 40000000, 'Google prices double on 2027-01-01')
on conflict (kind, valid_from) do nothing;

create or replace function public.ai_reserve_estimate_nano_usd(p_kind text)
returns bigint
language sql
stable
security definer
set search_path to ''
as $function$
  select e.nano_usd from public.ai_reserve_estimates e where e.kind = p_kind and e.valid_from <= current_date order by e.valid_from desc limit 1
$function$;
revoke all on function public.ai_reserve_estimate_nano_usd(text) from public, anon, authenticated;
grant execute on function public.ai_reserve_estimate_nano_usd(text) to service_role;

create or replace function public.ai_reserved_nano_usd(p_workspace_id uuid)
returns bigint
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((select count(*) from public.ai_interviews i where i.workspace_id = p_workspace_id and i.state in ('invited', 'in_progress')), 0)
           * coalesce(public.ai_reserve_estimate_nano_usd('interview'), 0)
       + coalesce((select count(*) from public.candidate_interviews c
                    where c.workspace_id = p_workspace_id
                      and c.state in ('invited', 'confirmed', 'reschedule_requested')
                      and (c.transcription_enabled is true or c.minutes_enabled is true)
                      and c.starts_at is not null and c.starts_at + interval '2 hours' > now()), 0)
           * coalesce(public.ai_reserve_estimate_nano_usd('meeting'), 0)
$function$;
revoke all on function public.ai_reserved_nano_usd(uuid) from public, anon, authenticated;
grant execute on function public.ai_reserved_nano_usd(uuid) to service_role;

alter table public.ai_interviews drop constraint if exists ai_interviews_blocked_reason_check;
alter table public.ai_interviews add constraint ai_interviews_blocked_reason_check
  check (blocked_reason in ('no_questions', 'no_plan', 'no_company_name', 'no_language', 'no_credits', 'ai_disabled', 'credits_reserved'));

create or replace function public.ai_credit_status(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_period public.workspace_ai_periods;
  v_ai boolean := true;
  v_questions boolean := true;
  v_interviews boolean := true;
  v_meetings boolean := true;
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
begin
  select s.ai_enabled, s.questions_enabled, s.interviews_enabled, s.meetings_enabled
    into v_ai, v_questions, v_interviews, v_meetings
    from public.workspace_ai_settings s where s.workspace_id = p_workspace_id;
  if not found then
    v_ai := true; v_questions := true; v_interviews := true; v_meetings := true;
  end if;
  v_switches := jsonb_build_object('aiEnabled', v_ai, 'questionsEnabled', v_questions, 'interviewsEnabled', v_interviews, 'meetingsEnabled', v_meetings);
  v_period := public.ai_ensure_period(p_workspace_id);
  if v_period.period_start is null then
    return jsonb_build_object('hasCredits', false, 'limit', 0, 'used', 0, 'remaining', 0, 'reserved', 0, 'reservedPercent', 0, 'free', 0, 'percent', 0, 'settings', v_switches,
      'canUse', jsonb_build_object('questions', false, 'interviews', false, 'meetings', false),
      'blockedBy', jsonb_build_object('questions', 'no_credits', 'interviews', 'no_credits', 'meetings', 'no_credits'));
  end if;
  select coalesce(sum(e.cost_nano_usd), 0) into v_cost from public.ai_usage_events e
   where e.workspace_id = p_workspace_id and e.period_start = v_period.period_start;
  v_used := floor(v_cost / v_period.credit_nano_usd);
  v_left := greatest(v_period.credit_limit - v_used, 0);
  v_reserved := ceil(public.ai_reserved_nano_usd(p_workspace_id)::numeric / v_period.credit_nano_usd);
  v_free := greatest(v_left - v_reserved, 0);
  v_est_interview := ceil(coalesce(public.ai_reserve_estimate_nano_usd('interview'), 0)::numeric / v_period.credit_nano_usd);
  v_est_meeting := ceil(coalesce(public.ai_reserve_estimate_nano_usd('meeting'), 0)::numeric / v_period.credit_nano_usd);
  v_can_q := v_ai and v_questions and v_free > 0;
  v_can_i := v_ai and v_interviews and v_free >= v_est_interview;
  v_can_m := v_ai and v_meetings and v_free >= v_est_meeting;
  return jsonb_build_object(
    'hasCredits', true, 'plan', v_period.plan, 'limit', v_period.credit_limit, 'used', v_used, 'remaining', v_left,
    'reserved', least(v_reserved, v_left), 'free', v_free,
    'percent', least(100, floor(v_used * 100.0 / v_period.credit_limit)),
    'reservedPercent', least(100 - least(100, floor(v_used * 100.0 / v_period.credit_limit)), ceil(least(v_reserved, v_left) * 100.0 / v_period.credit_limit)),
    'periodStart', v_period.period_start, 'periodEnd', v_period.period_end, 'settings', v_switches,
    'canUse', jsonb_build_object('questions', v_can_q, 'interviews', v_can_i, 'meetings', v_can_m),
    'blockedBy', jsonb_build_object(
      'questions', case when v_can_q then null when not (v_ai and v_questions) then 'ai_disabled' when v_left <= 0 then 'no_credits' else 'credits_reserved' end,
      'interviews', case when v_can_i then null when not (v_ai and v_interviews) then 'ai_disabled' when v_left < v_est_interview then 'no_credits' else 'credits_reserved' end,
      'meetings', case when v_can_m then null when not (v_ai and v_meetings) then 'ai_disabled' when v_left < v_est_meeting then 'no_credits' else 'credits_reserved' end)
  );
end;
$function$;
revoke all on function public.ai_credit_status(uuid) from public, anon, authenticated;
grant execute on function public.ai_credit_status(uuid) to service_role;
