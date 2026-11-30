-- AI credits, Phase 4: the e-mail to the owner when the period's credits reach 80% (owner decision, 2026-11-30). Once per period, to the OWNER of the workspace,
-- in the language of the owner's profile (English when none is chosen), by the edge function `ai-credit-alerts` (JWT off, harmless by hand: it only sends what is due, once).
--  * workspace_ai_periods.alert_80_sent_at: when the owner was told for that period (null = not yet). A period that changes plan in the middle keeps its mark.
--  * ai_credit_alerts_due(): the running periods at 80% or more that were not told yet, with the owner's e-mail and language. Service role only (it reads auth.users).
--  * ai_credit_alert_claim() / ai_credit_alert_release(): the function claims a period BEFORE sending (two runs can never send twice) and gives it back if the e-mail fails.
--  * ai_credit_alerts_tick(): every 10 minutes, only when something is due, wakes the function through pg_net. The address of the function is a row of
--    candidate_interview_settings (key credit_alerts_worker_url), set per project by the owner/operator, like the other workers; without it nothing runs.
--
-- To undo: select cron.unschedule('ai-credit-alerts-tick'); drop function if exists public.ai_credit_alerts_tick(), public.ai_credit_alert_release(uuid, timestamptz),
--   public.ai_credit_alert_claim(uuid, timestamptz), public.ai_credit_alerts_due(integer); alter table public.workspace_ai_periods drop column alert_80_sent_at;

alter table public.workspace_ai_periods add column if not exists alert_80_sent_at timestamptz;

create or replace function public.ai_credit_alerts_due(p_limit integer default 20)
returns table (workspace_id uuid, period_start timestamptz, period_end timestamptz, workspace_name text, owner_email text, owner_language text, used bigint, credit_limit bigint, percent integer)
language sql
stable
security definer
set search_path to ''
as $function$
  select p.workspace_id, p.period_start, p.period_end, w.name::text, u.email::text, pr.ui_language::text,
         floor(s.cost / p.credit_nano_usd)::bigint,
         p.credit_limit,
         least(100, floor(s.cost / p.credit_nano_usd * 100.0 / p.credit_limit))::integer
    from public.workspace_ai_periods p
    join public.workspaces w on w.id = p.workspace_id
    join auth.users u on u.id = w.owner_id
    left join public.profiles pr on pr.user_id = w.owner_id
    cross join lateral (
      select coalesce(sum(e.cost_nano_usd), 0)::numeric as cost
        from public.ai_usage_events e
       where e.workspace_id = p.workspace_id and e.period_start = p.period_start
    ) s
   where p.alert_80_sent_at is null
     and p.period_end > now()
     and s.cost / p.credit_nano_usd >= p.credit_limit * 0.8
   order by p.period_start
   limit greatest(1, least(coalesce(p_limit, 20), 100))
$function$;
revoke all on function public.ai_credit_alerts_due(integer) from public, anon, authenticated;
grant execute on function public.ai_credit_alerts_due(integer) to service_role;

create or replace function public.ai_credit_alert_claim(p_workspace_id uuid, p_period_start timestamptz)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_claimed boolean;
begin
  update public.workspace_ai_periods p set alert_80_sent_at = now()
   where p.workspace_id = p_workspace_id and p.period_start = p_period_start and p.alert_80_sent_at is null
  returning true into v_claimed;
  return coalesce(v_claimed, false);
end;
$function$;
revoke all on function public.ai_credit_alert_claim(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.ai_credit_alert_claim(uuid, timestamptz) to service_role;

create or replace function public.ai_credit_alert_release(p_workspace_id uuid, p_period_start timestamptz)
returns void
language sql
security definer
set search_path to ''
as $function$
  update public.workspace_ai_periods p set alert_80_sent_at = null where p.workspace_id = p_workspace_id and p.period_start = p_period_start;
$function$;
revoke all on function public.ai_credit_alert_release(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.ai_credit_alert_release(uuid, timestamptz) to service_role;

create or replace function public.ai_credit_alerts_tick()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_url text;
begin
  select value into v_url from public.candidate_interview_settings where key = 'credit_alerts_worker_url';
  if v_url is null or v_url = '' then return; end if;
  if not exists (select 1 from public.ai_credit_alerts_due(1)) then return; end if;
  perform net.http_post(url := v_url, headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"action": "tick"}'::jsonb);
end;
$function$;
revoke all on function public.ai_credit_alerts_tick() from public, anon, authenticated;
grant execute on function public.ai_credit_alerts_tick() to service_role;
select cron.schedule('ai-credit-alerts-tick', '*/10 * * * *', $$select public.ai_credit_alerts_tick()$$);
