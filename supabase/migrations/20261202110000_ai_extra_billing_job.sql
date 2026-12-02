-- AI credits, Phase 6 (pay as you go): the job that charges the extra. Owner decisions 2026-12-02; design in plano-creditos-ia.md, section 14.
--  * `ai_extra_work_pending()` says whether any period still has extra usage that is not settled (a cheap check, so the job wakes the function only when needed).
--  * `ai_extra_pending_list()` lists charges that were claimed but never finished (the function died between "claimed" and "paid or failed"); the
--    edge function `ai-extra-billing` retries them with the same Stripe idempotency keys, so a retry can never charge twice.
--  * `ai_extra_billing_tick()` runs every 10 minutes (cron job `ai-extra-billing-tick`) and calls the edge function through the address kept in
--    `candidate_interview_settings` under the key `ai_extra_billing_worker_url` (set it per project, like the other worker addresses; empty = does nothing).
--
-- To undo: select cron.unschedule('ai-extra-billing-tick'); drop function public.ai_extra_billing_tick(); drop function public.ai_extra_pending_list(integer, integer);
--   drop function public.ai_extra_work_pending(); delete from public.candidate_interview_settings where key = 'ai_extra_billing_worker_url';

create or replace function public.ai_extra_work_pending()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1
      from public.workspace_ai_periods p
      join public.ai_usage_events e on e.workspace_id = p.workspace_id and e.period_start = p.period_start
     group by p.workspace_id, p.period_start, p.credit_limit, p.credit_nano_usd
    having floor(sum(e.cost_nano_usd) / p.credit_nano_usd) - p.credit_limit
           > coalesce((select sum(c.credits) from public.ai_extra_charges c where c.workspace_id = p.workspace_id and c.period_start = p.period_start), 0)
  ) or exists (select 1 from public.ai_extra_charges c where c.status = 'pending');
$function$;
revoke all on function public.ai_extra_work_pending() from public, anon, authenticated;
grant execute on function public.ai_extra_work_pending() to service_role;

create or replace function public.ai_extra_pending_list(p_older_than_minutes integer default 5, p_limit integer default 20)
returns table (charge_id bigint, charge_workspace uuid, charge_period timestamptz, charge_kind text, charge_credits bigint, charge_cents integer, charge_invoice text)
language sql
stable
security definer
set search_path to ''
as $function$
  select c.id, c.workspace_id, c.period_start, c.kind, c.credits, c.amount_cents, c.stripe_invoice_id
    from public.ai_extra_charges c
   where c.status = 'pending' and c.updated_at < now() - make_interval(mins => greatest(p_older_than_minutes, 1))
   order by c.id
   limit greatest(p_limit, 1)
$function$;
revoke all on function public.ai_extra_pending_list(integer, integer) from public, anon, authenticated;
grant execute on function public.ai_extra_pending_list(integer, integer) to service_role;

create or replace function public.ai_extra_billing_tick()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_url text;
begin
  select value into v_url from public.candidate_interview_settings where key = 'ai_extra_billing_worker_url';
  if v_url is null or v_url = '' then return; end if;
  if not public.ai_extra_work_pending() then return; end if;
  perform net.http_post(url := v_url, headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"action": "tick"}'::jsonb);
end;
$function$;
revoke all on function public.ai_extra_billing_tick() from public, anon, authenticated;
grant execute on function public.ai_extra_billing_tick() to service_role;

select cron.schedule('ai-extra-billing-tick', '*/10 * * * *', $$select public.ai_extra_billing_tick()$$);
