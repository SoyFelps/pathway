-- AI credits, Phase 6: e-mails to the OWNER about pay as you go (owner decisions 2026-12-02). Four kinds, each sent ONCE:
--   'started'  the plan credits ran out and AI keeps working as extra usage (once per period);
--   'cap80'    the extra usage reached 80% of the monthly limit (only when there is a limit);
--   'cap100'   the extra usage reached the limit (new uses pause until it is raised or the period renews);
--   'failed'   a charge of the extra could not be paid, so the extra is paused (once per failed charge).
-- Same pattern as the 80% e-mail of the plan credits: the edge function `ai-credit-alerts` (JWT off) claims a row BEFORE sending (the primary key stops a double
-- send) and gives it back if the e-mail fails. `ai_credit_alerts_tick` now also wakes the function when one of these is due.
--
-- To undo: restore ai_credit_alerts_tick from 20261130170000_ai_credit_alerts.sql; drop function public.ai_extra_alert_release(uuid, timestamptz, text, text),
--   public.ai_extra_alert_claim(uuid, timestamptz, text, text), public.ai_extra_alerts_due(integer); drop table public.ai_extra_alerts.

create table if not exists public.ai_extra_alerts (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  period_start timestamptz not null,
  kind text not null check (kind in ('started', 'cap80', 'cap100', 'failed')),
  ref text not null default '',            -- the charge id for 'failed', empty for the others
  sent_at timestamptz not null default now(),
  primary key (workspace_id, period_start, kind, ref)
);
alter table public.ai_extra_alerts enable row level security;
revoke all on public.ai_extra_alerts from public, anon, authenticated;
grant all on public.ai_extra_alerts to service_role;
comment on table public.ai_extra_alerts is 'Which pay-as-you-go e-mails were already sent to the owner (one row per period, kind and charge). Written only by the edge function ai-credit-alerts through ai_extra_alert_claim.';

-- What is due now (VOLATILE on purpose: ai_credit_status may create the period row), with the owner's e-mail and language. It reads the same status the screens read, so the e-mail and the screen never disagree.
create or replace function public.ai_extra_alerts_due(p_limit integer default 20)
returns table (workspace_id uuid, period_start timestamptz, period_end timestamptz, workspace_name text, owner_email text, owner_language text, kind text, ref text,
               used_credits bigint, cap_credits bigint, used_cents integer, cap_usd numeric, amount_cents integer, price_cents integer)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r record;
  c record;
  v jsonb;
  v_ps timestamptz;
  v_used bigint;
  v_cap bigint;
  v_count integer := 0;
begin
  for r in
    select s.workspace_id as ws from public.workspace_ai_settings s where s.overage_enabled
    union
    select ch.workspace_id from public.ai_extra_charges ch where ch.status = 'failed'
  loop
    exit when v_count >= greatest(1, least(coalesce(p_limit, 20), 100));
    v := public.ai_credit_status(r.ws);
    if not coalesce((v ->> 'hasCredits')::boolean, false) then continue; end if;
    v_ps := (v ->> 'periodStart')::timestamptz;
    v_used := coalesce((v #>> '{extra,usedCredits}')::bigint, 0);
    v_cap := (v #>> '{extra,capCredits}')::bigint;
    -- the three kinds that depend on the running period (only while the extra is on)
    if coalesce((v #>> '{extra,enabled}')::boolean, false) then
      for c in
        select k.kind
          from (values ('started'), ('cap80'), ('cap100')) as k(kind)
         where not exists (select 1 from public.ai_extra_alerts a where a.workspace_id = r.ws and a.period_start = v_ps and a.kind = k.kind and a.ref = '')
           and case k.kind
                 when 'started' then v_used > 0
                 when 'cap80' then v_cap is not null and v_cap > 0 and v_used * 100 >= v_cap * 80
                 else v_cap is not null and v_cap > 0 and v_used >= v_cap end
      loop
        workspace_id := r.ws; period_start := v_ps; kind := c.kind; ref := '';
        used_credits := v_used; cap_credits := v_cap; used_cents := (v #>> '{extra,usedCents}')::integer; cap_usd := (v #>> '{extra,capUsd}')::numeric;
        amount_cents := null; price_cents := (v #>> '{extra,pricePerMillionCents}')::integer; period_end := (v ->> 'periodEnd')::timestamptz;
        select w.name::text, u.email::text, pr.ui_language::text into workspace_name, owner_email, owner_language
          from public.workspaces w join auth.users u on u.id = w.owner_id left join public.profiles pr on pr.user_id = w.owner_id where w.id = r.ws;
        v_count := v_count + 1;
        return next;
      end loop;
    end if;
    -- a charge that failed (any period)
    for c in
      select ch.id, ch.period_start as ps, ch.amount_cents as cents from public.ai_extra_charges ch
       where ch.workspace_id = r.ws and ch.status = 'failed'
         and not exists (select 1 from public.ai_extra_alerts a where a.workspace_id = r.ws and a.period_start = ch.period_start and a.kind = 'failed' and a.ref = ch.id::text)
       order by ch.id
    loop
      workspace_id := r.ws; period_start := c.ps; kind := 'failed'; ref := c.id::text;
      used_credits := v_used; cap_credits := v_cap; used_cents := (v #>> '{extra,usedCents}')::integer; cap_usd := (v #>> '{extra,capUsd}')::numeric;
      amount_cents := c.cents; price_cents := (v #>> '{extra,pricePerMillionCents}')::integer; period_end := (v ->> 'periodEnd')::timestamptz;
      select w.name::text, u.email::text, pr.ui_language::text into workspace_name, owner_email, owner_language
        from public.workspaces w join auth.users u on u.id = w.owner_id left join public.profiles pr on pr.user_id = w.owner_id where w.id = r.ws;
      v_count := v_count + 1;
      return next;
    end loop;
  end loop;
end;
$function$;
revoke all on function public.ai_extra_alerts_due(integer) from public, anon, authenticated;
grant execute on function public.ai_extra_alerts_due(integer) to service_role;

create or replace function public.ai_extra_alert_claim(p_workspace_id uuid, p_period_start timestamptz, p_kind text, p_ref text default '')
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_done boolean;
begin
  insert into public.ai_extra_alerts (workspace_id, period_start, kind, ref) values (p_workspace_id, p_period_start, p_kind, coalesce(p_ref, ''))
  on conflict do nothing returning true into v_done;
  return coalesce(v_done, false);
end;
$function$;
revoke all on function public.ai_extra_alert_claim(uuid, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.ai_extra_alert_claim(uuid, timestamptz, text, text) to service_role;

create or replace function public.ai_extra_alert_release(p_workspace_id uuid, p_period_start timestamptz, p_kind text, p_ref text default '')
returns void
language sql
security definer
set search_path to ''
as $function$
  delete from public.ai_extra_alerts a where a.workspace_id = p_workspace_id and a.period_start = p_period_start and a.kind = p_kind and a.ref = coalesce(p_ref, '');
$function$;
revoke all on function public.ai_extra_alert_release(uuid, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.ai_extra_alert_release(uuid, timestamptz, text, text) to service_role;

-- The job also wakes the function for these e-mails.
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
  if not exists (select 1 from public.ai_credit_alerts_due(1)) and not exists (select 1 from public.ai_extra_alerts_due(1)) then return; end if;
  perform net.http_post(url := v_url, headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"action": "tick"}'::jsonb);
end;
$function$;
revoke all on function public.ai_credit_alerts_tick() from public, anon, authenticated;
grant execute on function public.ai_credit_alerts_tick() to service_role;
