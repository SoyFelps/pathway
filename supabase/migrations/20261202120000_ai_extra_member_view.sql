-- AI credits, Phase 6: the team sees the extra bar (in CREDITS, never in dollars). Owner request 2026-12-02: on the Workspace screen the members must see how many extra
-- credits were used and how many are still available (or that there is no limit). The dollar amounts (limit in US$, charged, not charged) stay owner-only.
--
-- To undo: restore get_ai_credit_summary from 20261202100000_ai_extra_usage.sql.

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
      'noCap', v_status #> '{extra,noCap}', 'usedCredits', v_status #> '{extra,usedCredits}', 'capCredits', v_status #> '{extra,capCredits}'));
  end if;
  return v_status;
end;
$function$;
revoke all on function public.get_ai_credit_summary(uuid) from public, anon;
grant execute on function public.get_ai_credit_summary(uuid) to authenticated;
