-- AI credits, Phase 6: the extra that is still owed is charged BEFORE a workspace (or an account) is deleted, because the usage records go away with the workspace.
-- Owner decision 2026-12-02: when the subscription stops existing, the owed extra is charged at once; a rest under the minimum charge is forgiven.
--  * ai_extra_needs_settling(): does this workspace owe anything (extra usage not charged yet, or a charge still pending or failed)? Lets the billing function skip the
--    whole step when there is nothing to settle.
--  * ai_extra_claim_final(): claims the owed extra of EVERY period of the workspace as a 'final' charge (or forgives it when it is under the minimum), whether the
--    period is over or not and whether an earlier charge failed. Same write-first rule as ai_extra_claim. Called only by the edge function ai-extra-billing.
--
-- To undo: drop function public.ai_extra_claim_final(uuid); drop function public.ai_extra_needs_settling(uuid);

create or replace function public.ai_extra_needs_settling(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (select 1 from public.ai_extra_charges c where c.workspace_id = p_workspace_id and c.status in ('pending', 'failed'))
      or exists (
        select 1
          from public.workspace_ai_periods p
          join public.ai_usage_events e on e.workspace_id = p.workspace_id and e.period_start = p.period_start
         where p.workspace_id = p_workspace_id
         group by p.workspace_id, p.period_start, p.credit_limit, p.credit_nano_usd
        having floor(sum(e.cost_nano_usd) / p.credit_nano_usd) - p.credit_limit
               > coalesce((select sum(c.credits) from public.ai_extra_charges c where c.workspace_id = p.workspace_id and c.period_start = p.period_start), 0)
      )
$function$;
revoke all on function public.ai_extra_needs_settling(uuid) from public, anon, authenticated;
grant execute on function public.ai_extra_needs_settling(uuid) to service_role;

create or replace function public.ai_extra_claim_final(p_workspace_id uuid)
returns table (charge_id bigint, charge_workspace uuid, charge_period timestamptz, charge_kind text, charge_credits bigint, charge_cents integer)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_cfg public.ai_extra_config;
  r record;
  v_billed bigint;
  v_unbilled bigint;
  v_cents integer;
  v_seq integer;
  v_id bigint;
  v_status text;
begin
  select * into v_cfg from public.ai_extra_config c where c.id;
  for r in
    select p.period_start as ps, p.credit_limit, p.extra_cents_per_million as price,
           floor(sum(e.cost_nano_usd) / p.credit_nano_usd)::bigint as used
      from public.workspace_ai_periods p
      join public.ai_usage_events e on e.workspace_id = p.workspace_id and e.period_start = p.period_start
     where p.workspace_id = p_workspace_id
     group by p.period_start, p.credit_limit, p.credit_nano_usd, p.extra_cents_per_million
    having floor(sum(e.cost_nano_usd) / p.credit_nano_usd) > p.credit_limit
     order by p.period_start
  loop
    select coalesce(sum(c.credits), 0), coalesce(max(c.seq), 0) into v_billed, v_seq
      from public.ai_extra_charges c where c.workspace_id = p_workspace_id and c.period_start = r.ps;
    v_unbilled := (r.used - r.credit_limit) - v_billed;
    if v_unbilled <= 0 then continue; end if;
    v_cents := floor(v_unbilled / (1000000.0 / r.price));
    if v_cents >= v_cfg.min_cents then v_status := 'pending'; else v_status := 'waived'; v_cents := 0; end if;
    v_id := null;
    insert into public.ai_extra_charges (workspace_id, period_start, seq, kind, credits, amount_cents, status)
    values (p_workspace_id, r.ps, v_seq + 1, 'final', v_unbilled, v_cents, v_status)
    on conflict (workspace_id, period_start, seq) do nothing
    returning id into v_id;
    if v_id is not null and v_status = 'pending' then
      charge_id := v_id; charge_workspace := p_workspace_id; charge_period := r.ps; charge_kind := 'final'; charge_credits := v_unbilled; charge_cents := v_cents;
      return next;
    end if;
  end loop;
end;
$function$;
revoke all on function public.ai_extra_claim_final(uuid) from public, anon, authenticated;
grant execute on function public.ai_extra_claim_final(uuid) to service_role;
