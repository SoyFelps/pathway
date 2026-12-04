-- Session timeout (2026-12-03, owner decision): the owner of a workspace chooses after how long of inactivity the people of that workspace
-- are signed out (the browser enforces it; see session-timeout.js). No row = the default of 240 minutes (4 hours); a row with a null
-- idle_timeout_minutes = "never" (the owner turned it off); otherwise one of the listed values. The fixed rule of 24 hours is not stored here.
-- The table is read and written only through the two functions below (no grant to the browser roles).
-- Rollback: drop function if exists public.set_session_settings(uuid, integer), public.get_session_settings(uuid); drop table if exists public.workspace_session_settings;

create table if not exists public.workspace_session_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  idle_timeout_minutes integer check (idle_timeout_minutes is null or idle_timeout_minutes in (30, 60, 120, 240, 480, 720)),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
alter table public.workspace_session_settings enable row level security;
revoke all on public.workspace_session_settings from public, anon, authenticated;
grant all on public.workspace_session_settings to service_role;
comment on table public.workspace_session_settings is 'Idle timeout chosen by the owner of a workspace. No row = 240 minutes; null minutes = never. Changed only through set_session_settings.';

-- The owner and the members of the workspace read it (the timer runs for all of them).
create or replace function public.get_session_settings(p_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_found boolean;
  v_minutes integer;
begin
  if auth.uid() is null or not (
    exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = auth.uid())
    or public.workspace_user_is_member(p_workspace_id)
  ) then
    raise exception 'You do not have access to this workspace.' using errcode = '42501';
  end if;
  select true, s.idle_timeout_minutes into v_found, v_minutes from public.workspace_session_settings s where s.workspace_id = p_workspace_id;
  if v_found is not true then v_minutes := 240; end if;
  return jsonb_build_object('idleTimeoutMinutes', v_minutes);
end;
$function$;
revoke all on function public.get_session_settings(uuid) from public, anon;
grant execute on function public.get_session_settings(uuid) to authenticated;

-- Only the owner. p_idle_minutes: 30, 60, 120, 240, 480 or 720; null turns the idle timeout off.
create or replace function public.set_session_settings(p_workspace_id uuid, p_idle_minutes integer)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if auth.uid() is null or not exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = auth.uid()) then
    raise exception 'Only the owner of the workspace can change the session timeout.' using errcode = '42501';
  end if;
  if p_idle_minutes is not null and p_idle_minutes not in (30, 60, 120, 240, 480, 720) then
    raise exception 'Choose one of the listed times.' using errcode = '22023';
  end if;
  insert into public.workspace_session_settings (workspace_id, idle_timeout_minutes, updated_at, updated_by)
  values (p_workspace_id, p_idle_minutes, now(), auth.uid())
  on conflict (workspace_id) do update set idle_timeout_minutes = excluded.idle_timeout_minutes, updated_at = now(), updated_by = auth.uid();
  return jsonb_build_object('idleTimeoutMinutes', p_idle_minutes);
end;
$function$;
revoke all on function public.set_session_settings(uuid, integer) from public, anon;
grant execute on function public.set_session_settings(uuid, integer) to authenticated;
