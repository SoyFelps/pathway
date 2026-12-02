-- AI credits, Phase 6: what the screens show after the owner turns pay as you go OFF in the middle of a period. Owner decisions 2026-12-02.
--  * The "Extra usage" block stays on the screen until the period ends (while there is extra usage), with a small tag "Turned off on <date>". The date is kept in
--    `workspace_ai_settings.overage_disabled_at` (set when the switch goes from on to off, cleared when it is turned on again).
--  * `ai_credit_status` also returns, inside `extra`, `reservedCredits` (the part of the reserve for interviews already created that falls above the plan credits,
--    that is, extra usage that is still going to happen) and `disabledAt`. With the extra OFF, the screen draws the bar as used + reserved: purple = used, grey = reserved,
--    and it closes at 100% when the last reserve is used or released.
--  * `get_ai_credit_summary` gives the team the same two fields (no dollars).
--
-- To undo: restore ai_credit_status, get_ai_credit_summary and set_ai_settings from 20261202100000_ai_extra_usage.sql and 20261202120000_ai_extra_member_view.sql;
--   alter table public.workspace_ai_settings drop column overage_disabled_at.

alter table public.workspace_ai_settings add column if not exists overage_disabled_at timestamptz;
comment on column public.workspace_ai_settings.overage_disabled_at is 'When the owner turned pay as you go off (null while it is on or was never on).';

create or replace function public.ai_credit_status(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_period public.workspace_ai_periods;
  v_cfg public.ai_extra_config;
  v_ai boolean := true;
  v_questions boolean := true;
  v_interviews boolean := true;
  v_meetings boolean := true;
  v_ov boolean := false;
  v_cap numeric;
  v_nocap boolean := false;
  v_disabled_at timestamptz;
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
  v_cpc numeric;
  v_paused boolean;
  v_extra_used bigint;
  v_allow bigint;
  v_left_eff bigint;
  v_free_eff bigint;
  v_block text;
  v_paid bigint;
  v_owed bigint;
  v_extra jsonb;
begin
  select s.ai_enabled, s.questions_enabled, s.interviews_enabled, s.meetings_enabled, s.overage_enabled, s.overage_cap_usd, s.overage_no_cap, s.overage_disabled_at
    into v_ai, v_questions, v_interviews, v_meetings, v_ov, v_cap, v_nocap, v_disabled_at
    from public.workspace_ai_settings s where s.workspace_id = p_workspace_id;
  if not found then
    v_ai := true; v_questions := true; v_interviews := true; v_meetings := true; v_ov := false; v_cap := null; v_nocap := false; v_disabled_at := null;
  end if;
  v_switches := jsonb_build_object('aiEnabled', v_ai, 'questionsEnabled', v_questions, 'interviewsEnabled', v_interviews, 'meetingsEnabled', v_meetings);
  v_period := public.ai_ensure_period(p_workspace_id);
  if v_period.period_start is null then
    return jsonb_build_object('hasCredits', false, 'limit', 0, 'used', 0, 'remaining', 0, 'reserved', 0, 'reservedPercent', 0, 'free', 0, 'percent', 0, 'settings', v_switches,
      'extra', jsonb_build_object('enabled', false, 'paused', false, 'block', null),
      'canUse', jsonb_build_object('questions', false, 'interviews', false, 'meetings', false),
      'blockedBy', jsonb_build_object('questions', 'no_credits', 'interviews', 'no_credits', 'meetings', 'no_credits'));
  end if;
  select * into v_cfg from public.ai_extra_config c where c.id;
  select coalesce(sum(e.cost_nano_usd), 0) into v_cost from public.ai_usage_events e
   where e.workspace_id = p_workspace_id and e.period_start = v_period.period_start;
  v_used := floor(v_cost / v_period.credit_nano_usd);
  v_cpc := 1000000.0 / v_period.extra_cents_per_million;
  v_extra_used := greatest(v_used - v_period.credit_limit, 0);
  v_paused := exists (select 1 from public.ai_extra_charges c where c.workspace_id = p_workspace_id and c.status = 'failed');
  v_allow := case when not v_ov or v_paused then 0 when v_nocap then 9000000000000000 else floor(coalesce(v_cap, 0) * 100 * v_cpc) end;
  v_left := greatest(v_period.credit_limit - v_used, 0);
  v_left_eff := greatest(v_period.credit_limit + v_allow - v_used, 0);
  v_reserved := ceil(public.ai_reserved_nano_usd(p_workspace_id)::numeric / v_period.credit_nano_usd);
  v_free := greatest(v_left - v_reserved, 0);
  v_free_eff := greatest(v_left_eff - v_reserved, 0);
  v_est_interview := ceil(coalesce(public.ai_reserve_estimate_nano_usd('interview'), 0)::numeric / v_period.credit_nano_usd);
  v_est_meeting := ceil(coalesce(public.ai_reserve_estimate_nano_usd('meeting'), 0)::numeric / v_period.credit_nano_usd);
  v_can_q := v_ai and v_questions and v_free_eff > 0;
  v_can_i := v_ai and v_interviews and v_free_eff >= v_est_interview;
  v_can_m := v_ai and v_meetings and v_free_eff >= v_est_meeting;
  v_block := case when not v_ov then null
                  when v_used < v_period.credit_limit then null
                  when v_paused then 'paused'
                  when not v_nocap and v_used >= v_period.credit_limit + v_allow then 'cap'
                  else null end;
  select coalesce(sum(c.amount_cents) filter (where c.status = 'paid'), 0), coalesce(sum(c.amount_cents) filter (where c.status in ('pending', 'failed')), 0)
    into v_paid, v_owed from public.ai_extra_charges c where c.workspace_id = p_workspace_id and c.period_start = v_period.period_start;
  v_extra := jsonb_build_object(
    'enabled', v_ov, 'noCap', v_nocap, 'capUsd', v_cap,
    'capCredits', case when v_nocap or v_cap is null then null else floor(v_cap * 100 * v_cpc) end,
    'usedCredits', v_extra_used, 'usedCents', floor(v_extra_used / v_cpc),
    'reservedCredits', greatest(v_reserved - v_left, 0), 'disabledAt', case when v_ov then null else v_disabled_at end,
    'chargedCents', v_paid, 'owedCents', v_owed,
    'pricePerMillionCents', v_period.extra_cents_per_million, 'stepCents', v_cfg.step_cents, 'minCents', v_cfg.min_cents,
    'paused', v_paused, 'block', v_block);
  return jsonb_build_object(
    'hasCredits', true, 'plan', v_period.plan, 'limit', v_period.credit_limit, 'used', v_used, 'remaining', v_left,
    'reserved', least(v_reserved, v_left), 'free', v_free,
    'percent', least(100, floor(v_used * 100.0 / v_period.credit_limit)),
    'reservedPercent', least(100 - least(100, floor(v_used * 100.0 / v_period.credit_limit)), ceil(least(v_reserved, v_left) * 100.0 / v_period.credit_limit)),
    'periodStart', v_period.period_start, 'periodEnd', v_period.period_end, 'settings', v_switches, 'extra', v_extra,
    'canUse', jsonb_build_object('questions', v_can_q, 'interviews', v_can_i, 'meetings', v_can_m),
    'blockedBy', jsonb_build_object(
      'questions', case when v_can_q then null when not (v_ai and v_questions) then 'ai_disabled' when v_left_eff <= 0 then 'no_credits' else 'credits_reserved' end,
      'interviews', case when v_can_i then null when not (v_ai and v_interviews) then 'ai_disabled' when v_left_eff < v_est_interview then 'no_credits' else 'credits_reserved' end,
      'meetings', case when v_can_m then null when not (v_ai and v_meetings) then 'ai_disabled' when v_left_eff < v_est_meeting then 'no_credits' else 'credits_reserved' end)
  );
end;
$function$;
revoke all on function public.ai_credit_status(uuid) from public, anon, authenticated;
grant execute on function public.ai_credit_status(uuid) to service_role;

create or replace function public.get_ai_credit_summary(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_status jsonb;
begin
  if not public.workspace_user_has_active_subscription(p_workspace_id) then
    raise exception 'You do not have access to this workspace.' using errcode = '42501';
  end if;
  v_status := public.ai_credit_status(p_workspace_id);
  if v_status ? 'extra' and not exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = auth.uid()) then
    v_status := jsonb_set(v_status, '{extra}', jsonb_build_object(
      'enabled', v_status #> '{extra,enabled}', 'paused', v_status #> '{extra,paused}', 'block', v_status #> '{extra,block}',
      'noCap', v_status #> '{extra,noCap}', 'usedCredits', v_status #> '{extra,usedCredits}', 'capCredits', v_status #> '{extra,capCredits}',
      'reservedCredits', v_status #> '{extra,reservedCredits}', 'disabledAt', v_status #> '{extra,disabledAt}'));
  end if;
  return v_status;
end;
$function$;
revoke all on function public.get_ai_credit_summary(uuid) from public, anon;
grant execute on function public.get_ai_credit_summary(uuid) to authenticated;

create or replace function public.set_ai_settings(p_workspace_id uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_row public.workspace_ai_settings;
  v_enable boolean;
  v_nocap boolean;
  v_cap numeric;
  v_used_cents numeric;
begin
  if auth.uid() is null or not exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = auth.uid()) then
    raise exception 'Only the owner of the workspace can change the AI settings.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_patch) is distinct from 'object' then
    raise exception 'Send the settings as an object.' using errcode = '22023';
  end if;
  insert into public.workspace_ai_settings (workspace_id) values (p_workspace_id) on conflict (workspace_id) do nothing;
  select * into v_row from public.workspace_ai_settings s where s.workspace_id = p_workspace_id for update;

  v_enable := case when jsonb_typeof(p_patch -> 'overageEnabled') = 'boolean' then (p_patch ->> 'overageEnabled')::boolean else v_row.overage_enabled end;
  v_nocap := case when jsonb_typeof(p_patch -> 'overageNoCap') = 'boolean' then (p_patch ->> 'overageNoCap')::boolean else v_row.overage_no_cap end;
  v_cap := v_row.overage_cap_usd;
  if p_patch ? 'overageCapUsd' then
    if jsonb_typeof(p_patch -> 'overageCapUsd') = 'null' then
      v_cap := null;
    elsif jsonb_typeof(p_patch -> 'overageCapUsd') = 'number' then
      v_cap := round((p_patch ->> 'overageCapUsd')::numeric, 2);
    else
      raise exception 'The monthly limit must be a number of dollars.' using errcode = '22023';
    end if;
  end if;
  if v_nocap then v_cap := null; end if;
  if v_cap is not null and (v_cap < 1 or v_cap > 100000) then
    raise exception 'The monthly limit must be between US$ 1 and US$ 100,000.' using errcode = '22023';
  end if;
  if v_enable then
    if not v_nocap and v_cap is null then
      raise exception 'Choose a monthly spending limit, or choose no limit.' using errcode = '22023';
    end if;
    if not public.workspace_user_has_active_subscription(p_workspace_id) then
      raise exception 'Pay as you go needs an active paid plan.' using errcode = '22023';
    end if;
    if v_cap is not null then
      v_used_cents := coalesce((public.ai_credit_status(p_workspace_id) #>> '{extra,usedCents}')::numeric, 0);
      if v_cap * 100 < v_used_cents then
        raise exception 'The limit cannot be lower than the extra usage already in this period.' using errcode = '22023';
      end if;
    end if;
  end if;

  update public.workspace_ai_settings s set
    ai_enabled = case when jsonb_typeof(p_patch -> 'aiEnabled') = 'boolean' then (p_patch ->> 'aiEnabled')::boolean else s.ai_enabled end,
    questions_enabled = case when jsonb_typeof(p_patch -> 'questionsEnabled') = 'boolean' then (p_patch ->> 'questionsEnabled')::boolean else s.questions_enabled end,
    interviews_enabled = case when jsonb_typeof(p_patch -> 'interviewsEnabled') = 'boolean' then (p_patch ->> 'interviewsEnabled')::boolean else s.interviews_enabled end,
    meetings_enabled = case when jsonb_typeof(p_patch -> 'meetingsEnabled') = 'boolean' then (p_patch ->> 'meetingsEnabled')::boolean else s.meetings_enabled end,
    overage_enabled = v_enable, overage_no_cap = v_nocap, overage_cap_usd = v_cap,
    overage_disabled_at = case when v_enable then null when s.overage_enabled then now() else s.overage_disabled_at end,
    updated_at = now(), updated_by = auth.uid()
   where s.workspace_id = p_workspace_id
  returning * into v_row;
  return jsonb_build_object('aiEnabled', v_row.ai_enabled, 'questionsEnabled', v_row.questions_enabled, 'interviewsEnabled', v_row.interviews_enabled, 'meetingsEnabled', v_row.meetings_enabled,
                            'overageEnabled', v_row.overage_enabled, 'overageNoCap', v_row.overage_no_cap, 'overageCapUsd', v_row.overage_cap_usd);
end;
$function$;
revoke all on function public.set_ai_settings(uuid, jsonb) from public, anon;
grant execute on function public.set_ai_settings(uuid, jsonb) to authenticated;
