-- AI credits: a plan UPGRADE in the middle of a period (Business to Agency) is immediate and its credits are PROPORTIONAL to the time that is left
-- (owner decision, 2026-11-30), exactly like the charge Stripe makes (prorated by the second, see the changePlan action of the billing function).
--
--   credits of the running period = what the period already had + (share of the period that is left) x (what the new plan adds)
--   Business to Agency with half of the period left: 1,000,000 + 0.5 x (10,000,000 - 1,000,000) = 5,500,000 credits.
--
-- The calculation is done in dollars (limit x value of one credit) and shown in credits of the NEW plan, so it stays right even if the two plans
-- have a different credit value some day. What was already used is stored in dollars in the ledger, so it never has to be recalculated.
-- Only an upgrade inside the same period acts: a renewal (the period changes too, a new snapshot is made with the new plan in full) and a
-- downgrade (scheduled for the end of the period already paid) do nothing here. Running it twice changes nothing.
--
-- To undo: drop trigger if exists workspace_subscriptions_ai_upgrade on public.workspace_subscriptions; drop function if exists public.ai_credits_on_plan_upgrade();

create or replace function public.ai_credits_on_plan_upgrade()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_old public.ai_plan_config;
  v_new public.ai_plan_config;
  v_period public.workspace_ai_periods;
  v_start timestamptz;
  v_end timestamptz;
  v_now timestamptz := now();
  v_old_value numeric;
  v_new_value numeric;
  v_budget_before numeric;
  v_budget_after numeric;
  v_fraction numeric;
begin
  if new.status <> 'active' or new.current_period_end is null or new.current_period_end <= v_now
     or new.current_period_end is distinct from old.current_period_end then
    return new;
  end if;
  select * into v_old from public.ai_plan_config c where c.plan = old.plan;
  select * into v_new from public.ai_plan_config c where c.plan = new.plan;
  if v_old.plan is null or v_new.plan is null then
    return new;
  end if;
  v_old_value := (v_old.price_usd * v_old.ai_percent / 100) * 1000000000 / v_old.credit_limit;
  v_new_value := (v_new.price_usd * v_new.ai_percent / 100) * 1000000000 / v_new.credit_limit;
  if v_new.credit_limit * v_new_value <= v_old.credit_limit * v_old_value then
    return new; -- not an upgrade
  end if;
  v_start := coalesce(new.current_period_start, new.current_period_end - interval '1 month');
  v_end := new.current_period_end;
  -- the period as it was before the upgrade (made now when nobody had used AI in it yet)
  insert into public.workspace_ai_periods (workspace_id, period_start, period_end, plan, credit_limit, credit_nano_usd)
  values (new.workspace_id, v_start, v_end, v_old.plan, v_old.credit_limit, v_old_value)
  on conflict (workspace_id, period_start) do nothing;
  select * into v_period from public.workspace_ai_periods p where p.workspace_id = new.workspace_id and p.period_start = v_start;
  if v_period.plan = v_new.plan then
    return new; -- already upgraded
  end if;
  v_fraction := greatest(0, least(1, extract(epoch from (v_end - v_now)) / nullif(extract(epoch from (v_end - v_start)), 0)));
  v_budget_before := v_period.credit_limit * v_period.credit_nano_usd;
  v_budget_after := v_new.credit_limit * v_new_value;
  update public.workspace_ai_periods p set
    plan = v_new.plan,
    credit_nano_usd = v_new_value,
    credit_limit = floor((v_budget_before + v_fraction * greatest(v_budget_after - v_budget_before, 0)) / v_new_value)
  where p.workspace_id = new.workspace_id and p.period_start = v_start;
  return new;
end;
$function$;
revoke all on function public.ai_credits_on_plan_upgrade() from public, anon, authenticated;
grant execute on function public.ai_credits_on_plan_upgrade() to service_role;

drop trigger if exists workspace_subscriptions_ai_upgrade on public.workspace_subscriptions;
create trigger workspace_subscriptions_ai_upgrade
  after update of plan on public.workspace_subscriptions
  for each row when (old.plan is distinct from new.plan)
  execute function public.ai_credits_on_plan_upgrade();
