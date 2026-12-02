-- AI credits, Phase 6: "pay as you go" (extra usage). Owner decisions 2026-12-02; plan and design in plano-creditos-ia.md, sections 13 and 14.
--  * The owner turns extra usage ON in My Plan (OFF by default), with a monthly cap in US$ or "no cap". The extra costs US$ 10.00 per 1 million credits
--    (1 cent = 1,000 credits), taken from the period snapshot `workspace_ai_periods.extra_cents_per_million`.
--  * `ai_credit_status` counts the cap as extra room above the plan credits (no cap = no limit) and returns an `extra` object. blockedBy keeps its old
--    reasons (no_credits / credits_reserved / ai_disabled); `extra.block` says WHY a use is blocked when extra is on ('cap' = the month's cap was reached,
--    'paused' = an extra charge failed and the extra waits until it is paid).
--  * `ai_extra_charges` is the book of what was charged. `ai_extra_claim()` (service role, called by the edge function `ai-extra-billing`) decides what is
--    due and writes the row BEFORE Stripe is called (the unique key is what stops a double charge): a "threshold" charge every about US$ 20 while the period
--    runs, a "period_end" or "final" charge for the rest when the period (or the subscription) ends, and a "waived" row when the rest is under US$ 0.50
--    (forgiven, never carried to the next period). A workspace with a FAILED charge gets no new charges until it is paid.
--  * The extra is counted from the ledger whether the switch is on or off (turning it off only stops NEW extra usage).
--
-- Applied to STAGING first. The next backup must add the new table and functions to 06_grants.sql and the table to the data restore.
--
-- To undo: drop function if exists public.ai_extra_set_status(bigint, text, text, text, text); drop function if exists public.ai_extra_claim(integer);
--   drop table if exists public.ai_extra_charges; drop table if exists public.ai_extra_config; alter table public.workspace_ai_periods drop column extra_cents_per_million;
--   alter table public.workspace_ai_settings drop constraint workspace_ai_settings_overage_check, drop column overage_cap_usd, drop column overage_no_cap;
--   and restore ai_ensure_period, ai_credit_status, get_ai_credit_summary and set_ai_settings from 20261130130000_ai_credits.sql, 20261130160000_ai_credits_limits.sql
--   and 20261130180000_ai_credits_reserve.sql.

-- ---------------------------------------------------------------------------------------------------------------- settings
alter table public.workspace_ai_settings add column if not exists overage_cap_usd numeric(10, 2);
alter table public.workspace_ai_settings add column if not exists overage_no_cap boolean not null default false;
alter table public.workspace_ai_settings drop constraint if exists workspace_ai_settings_overage_check;
alter table public.workspace_ai_settings add constraint workspace_ai_settings_overage_check
  check ((not overage_no_cap or overage_cap_usd is null) and (not overage_enabled or overage_no_cap or (overage_cap_usd is not null and overage_cap_usd > 0)));
comment on column public.workspace_ai_settings.overage_enabled is 'Pay as you go: when on, AI keeps working after the plan credits are used, up to overage_cap_usd (or with no cap). Off by default.';

-- ---------------------------------------------------------------------------------------------------------------- configuration
create table if not exists public.ai_extra_config (
  id boolean primary key default true check (id),
  price_cents_per_million integer not null default 1000 check (price_cents_per_million > 0), -- US$ 10.00 per 1 million credits
  step_cents integer not null default 2000 check (step_cents > 0),                            -- a charge every about US$ 20 of extra
  min_cents integer not null default 50 check (min_cents > 0),                                -- Stripe's minimum charge; a smaller rest at the end is forgiven
  updated_at timestamptz not null default now()
);
alter table public.ai_extra_config enable row level security;
revoke all on public.ai_extra_config from public, anon, authenticated;
grant all on public.ai_extra_config to service_role;
comment on table public.ai_extra_config is 'Pay as you go: price of the extra, size of the partial charge and the minimum charge. One row. A price change only applies to the periods that start later.';
insert into public.ai_extra_config (id) values (true) on conflict (id) do nothing;

alter table public.workspace_ai_periods add column if not exists extra_cents_per_million integer not null default 1000 check (extra_cents_per_million > 0);
comment on column public.workspace_ai_periods.extra_cents_per_million is 'The price of the extra (cents per 1 million credits) that was in force when the period started being used.';

-- ---------------------------------------------------------------------------------------------------------------- what was charged
create table if not exists public.ai_extra_charges (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  period_start timestamptz not null,
  seq integer not null check (seq > 0),
  kind text not null check (kind in ('threshold', 'period_end', 'final')),
  credits bigint not null check (credits >= 0),   -- the extra credits this row settles
  amount_cents integer not null check (amount_cents >= 0),
  status text not null check (status in ('pending', 'paid', 'failed', 'waived')),
  stripe_invoice_id text,
  failure text check (failure is null or char_length(failure) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  unique (workspace_id, period_start, seq),
  check ((status = 'waived') = (amount_cents = 0))
);
create index if not exists ai_extra_charges_workspace on public.ai_extra_charges (workspace_id, period_start);
create index if not exists ai_extra_charges_failed on public.ai_extra_charges (workspace_id) where status = 'failed';
create unique index if not exists ai_extra_charges_invoice on public.ai_extra_charges (stripe_invoice_id) where stripe_invoice_id is not null;
alter table public.ai_extra_charges enable row level security;
revoke all on public.ai_extra_charges from public, anon, authenticated;
grant all on public.ai_extra_charges to service_role;
grant usage, select on sequence public.ai_extra_charges_id_seq to service_role;
comment on table public.ai_extra_charges is 'Book of the pay-as-you-go charges: one row per Stripe invoice (or per forgiven rest). Written only by ai_extra_claim and ai_extra_set_status (service role); the browser reads it only through security-definer functions.';

-- ---------------------------------------------------------------------------------------------------------------- period snapshot now also keeps the price of the extra
create or replace function public.ai_ensure_period(p_workspace_id uuid)
returns public.workspace_ai_periods
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_sub record;
  v_cfg public.ai_plan_config;
  v_start timestamptz;
  v_price integer;
  v_row public.workspace_ai_periods;
begin
  select s.plan, s.current_period_start, s.current_period_end into v_sub
    from public.workspace_subscriptions s
   where s.workspace_id = p_workspace_id and s.status = 'active' and s.current_period_end > now();
  if not found then
    return null;
  end if;
  select * into v_cfg from public.ai_plan_config c where c.plan = v_sub.plan;
  if not found then
    return null;
  end if;
  select c.price_cents_per_million into v_price from public.ai_extra_config c where c.id;
  v_start := coalesce(v_sub.current_period_start, v_sub.current_period_end - interval '1 month');
  insert into public.workspace_ai_periods (workspace_id, period_start, period_end, plan, credit_limit, credit_nano_usd, extra_cents_per_million)
  values (p_workspace_id, v_start, v_sub.current_period_end, v_cfg.plan, v_cfg.credit_limit,
          (v_cfg.price_usd * v_cfg.ai_percent / 100) * 1000000000 / v_cfg.credit_limit, coalesce(v_price, 1000))
  on conflict (workspace_id, period_start) do nothing;
  select * into v_row from public.workspace_ai_periods p where p.workspace_id = p_workspace_id and p.period_start = v_start;
  return v_row;
end;
$function$;
revoke all on function public.ai_ensure_period(uuid) from public, anon, authenticated;
grant execute on function public.ai_ensure_period(uuid) to service_role;

-- ---------------------------------------------------------------------------------------------------------------- the status the whole product reads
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
  v_cpc numeric;            -- credits in one cent of extra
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
  select s.ai_enabled, s.questions_enabled, s.interviews_enabled, s.meetings_enabled, s.overage_enabled, s.overage_cap_usd, s.overage_no_cap
    into v_ai, v_questions, v_interviews, v_meetings, v_ov, v_cap, v_nocap
    from public.workspace_ai_settings s where s.workspace_id = p_workspace_id;
  if not found then
    v_ai := true; v_questions := true; v_interviews := true; v_meetings := true; v_ov := false; v_cap := null; v_nocap := false;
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
  -- the room above the plan credits: nothing when the extra is off or paused, the cap in credits, or (no cap) practically unlimited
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

-- What the screens read. Every member sees whether the extra is on, paused or at its cap; only the OWNER sees the amounts in dollars.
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
    v_status := jsonb_set(v_status, '{extra}', jsonb_build_object('enabled', v_status #> '{extra,enabled}', 'paused', v_status #> '{extra,paused}', 'block', v_status #> '{extra,block}'));
  end if;
  return v_status;
end;
$function$;
revoke all on function public.get_ai_credit_summary(uuid) from public, anon;
grant execute on function public.get_ai_credit_summary(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------- the owner's switches (now with the extra)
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
    updated_at = now(), updated_by = auth.uid()
   where s.workspace_id = p_workspace_id
  returning * into v_row;
  return jsonb_build_object('aiEnabled', v_row.ai_enabled, 'questionsEnabled', v_row.questions_enabled, 'interviewsEnabled', v_row.interviews_enabled, 'meetingsEnabled', v_row.meetings_enabled,
                            'overageEnabled', v_row.overage_enabled, 'overageNoCap', v_row.overage_no_cap, 'overageCapUsd', v_row.overage_cap_usd);
end;
$function$;
revoke all on function public.set_ai_settings(uuid, jsonb) from public, anon;
grant execute on function public.set_ai_settings(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------- what is due now (called by ai-extra-billing, service role)
-- Decides and WRITES, in one step, every charge that is due; returns only the new PENDING rows (the edge function charges them in Stripe).
-- The extra of a period = credits used above the plan limit. A running period is charged every `step_cents`; an ended period (or a subscription that is no longer
-- alive) is charged for the rest, or forgiven when the rest is under `min_cents`. A workspace with a failed charge gets nothing new until it is paid.
create or replace function public.ai_extra_claim(p_limit integer default 50)
returns table (charge_id bigint, charge_workspace uuid, charge_period timestamptz, charge_kind text, charge_credits bigint, charge_cents integer)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_cfg public.ai_extra_config;
  r record;
  v_extra bigint;
  v_billed bigint;
  v_unbilled bigint;
  v_cpc numeric;
  v_cents integer;
  v_credits bigint;
  v_kind text;
  v_status text;
  v_seq integer;
  v_id bigint;
  v_paused boolean;
  v_done integer := 0;
begin
  select * into v_cfg from public.ai_extra_config c where c.id;
  for r in
    select p.workspace_id as ws, p.period_start as ps, p.period_end as pe, p.credit_limit, p.credit_nano_usd, p.extra_cents_per_million as price,
           floor(sum(e.cost_nano_usd) / p.credit_nano_usd)::bigint as used,
           (p.period_end <= now() or not exists (select 1 from public.workspace_subscriptions s
                                                  where s.workspace_id = p.workspace_id and s.status = 'active' and s.current_period_end > now())) as ended
      from public.workspace_ai_periods p
      join public.ai_usage_events e on e.workspace_id = p.workspace_id and e.period_start = p.period_start
     group by p.workspace_id, p.period_start, p.period_end, p.credit_limit, p.credit_nano_usd, p.extra_cents_per_million
    having floor(sum(e.cost_nano_usd) / p.credit_nano_usd) > p.credit_limit
     order by p.period_start
  loop
    exit when v_done >= p_limit;
    v_extra := r.used - r.credit_limit;
    select coalesce(sum(c.credits), 0), coalesce(max(c.seq), 0) into v_billed, v_seq
      from public.ai_extra_charges c where c.workspace_id = r.ws and c.period_start = r.ps;
    v_unbilled := v_extra - v_billed;
    if v_unbilled <= 0 then continue; end if;
    v_cpc := 1000000.0 / r.price;
    v_cents := floor(v_unbilled / v_cpc);
    v_paused := exists (select 1 from public.ai_extra_charges c where c.workspace_id = r.ws and c.status = 'failed');
    v_kind := null;
    if r.ended then
      if v_cents >= v_cfg.min_cents then
        if v_paused then continue; end if;
        v_kind := case when r.pe <= now() then 'period_end' else 'final' end;
        v_credits := v_unbilled;
        v_status := 'pending';
      else
        v_kind := case when r.pe <= now() then 'period_end' else 'final' end;
        v_credits := v_unbilled;
        v_cents := 0;
        v_status := 'waived';
      end if;
    elsif v_cents >= v_cfg.step_cents and not v_paused then
      v_kind := 'threshold';
      v_credits := floor(v_cents * v_cpc);
      v_status := 'pending';
    end if;
    if v_kind is null then continue; end if;
    insert into public.ai_extra_charges (workspace_id, period_start, seq, kind, credits, amount_cents, status)
    values (r.ws, r.ps, v_seq + 1, v_kind, v_credits, v_cents, v_status)
    on conflict (workspace_id, period_start, seq) do nothing
    returning id into v_id;
    if v_id is not null and v_status = 'pending' then
      charge_id := v_id; charge_workspace := r.ws; charge_period := r.ps; charge_kind := v_kind; charge_credits := v_credits; charge_cents := v_cents;
      v_done := v_done + 1;
      return next;
    end if;
    v_id := null;
  end loop;
end;
$function$;
revoke all on function public.ai_extra_claim(integer) from public, anon, authenticated;
grant execute on function public.ai_extra_claim(integer) to service_role;

-- Records what happened to a charge (by row id or by Stripe invoice id). A paid row never goes back to failed.
create or replace function public.ai_extra_set_status(p_charge_id bigint, p_invoice_id text, p_status text, p_stripe_invoice_id text default null, p_failure text default null)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_count integer;
begin
  if p_status not in ('pending', 'paid', 'failed') then
    raise exception 'ai_extra_set_status: unknown status' using errcode = '22023';
  end if;
  if p_charge_id is null and p_invoice_id is null then
    raise exception 'ai_extra_set_status: send a charge id or an invoice id' using errcode = '22023';
  end if;
  update public.ai_extra_charges c set
    status = p_status,
    stripe_invoice_id = coalesce(p_stripe_invoice_id, c.stripe_invoice_id),
    failure = case when p_status = 'failed' then left(p_failure, 300) else null end,
    paid_at = case when p_status = 'paid' then now() else c.paid_at end,
    updated_at = now()
   where c.status <> 'waived' and c.status <> 'paid'
     and ((p_charge_id is not null and c.id = p_charge_id) or (p_charge_id is null and c.stripe_invoice_id = p_invoice_id));
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;
revoke all on function public.ai_extra_set_status(bigint, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ai_extra_set_status(bigint, text, text, text, text) to service_role;
