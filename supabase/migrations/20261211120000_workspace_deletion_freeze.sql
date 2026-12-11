-- Scheduled deletion, stage 1 (plano-exclusao-agendada.md, owner decisions 2026-12-11): the base in the database, nothing visible yet.
-- A workspace with a row in workspace_deletion_schedules is FROZEN until its final deletion (30 days later) or a restore:
--   * nobody reaches its data through the app, the owner included (the permission helpers answer false);
--   * its public job pages are closed (get_published_flow answers nothing), but no job is changed, so a restore brings everything back;
--   * it no longer counts in the limit of 5 owned workspaces (like a deleted GitHub repository; a restore needs a free place, stage 2);
--   * owner-only settings cannot be changed.
-- Nothing is deleted here. Writing the schedule (schedule, restore, final deletion) is done by the edge functions with the service role (stage 2).

create table public.workspace_deletion_schedules (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('workspace', 'account')),
  requested_at timestamptz not null default now(),
  delete_after timestamptz not null,
  reminder_sent_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  last_error text check (last_error is null or char_length(last_error) <= 500),
  check (delete_after > requested_at)
);
create index workspace_deletion_schedules_due_idx on public.workspace_deletion_schedules (delete_after);
create index workspace_deletion_schedules_owner_idx on public.workspace_deletion_schedules (owner_id);

alter table public.workspace_deletion_schedules enable row level security;
revoke all on table public.workspace_deletion_schedules from public, anon, authenticated;
grant all on table public.workspace_deletion_schedules to service_role;

-- Is this workspace scheduled for deletion? Readable by the signed-in roles because a row policy below uses it; it only says yes or no.
create or replace function public.workspace_is_frozen(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (select 1 from public.workspace_deletion_schedules s where s.workspace_id = p_workspace_id);
$function$;
revoke all on function public.workspace_is_frozen(uuid) from public, anon;
grant execute on function public.workspace_is_frozen(uuid) to authenticated, service_role;

-- Used inside the owner-only functions below.
create or replace function public.assert_workspace_not_frozen(p_workspace_id uuid)
returns void
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if public.workspace_is_frozen(p_workspace_id) then
    raise exception 'This workspace is scheduled for deletion.' using errcode = '55000';
  end if;
end;
$function$;
revoke all on function public.assert_workspace_not_frozen(uuid) from public, anon, authenticated;
grant execute on function public.assert_workspace_not_frozen(uuid) to service_role;

-- 1) The permission helpers: a frozen workspace gives nobody access, the owner included.
create or replace function public.workspace_user_has_permission(p_workspace_id uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when auth.uid() is null then false
    when public.workspace_is_frozen(p_workspace_id) then false
    when exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = auth.uid()) then true
    else exists (
      select 1
      from public.workspace_members m
      where m.workspace_id = p_workspace_id
        and m.user_id = auth.uid()
        and public.workspace_has_active_subscription(p_workspace_id)
        and case p_permission
          when 'flows' then m.can_flows
          when 'companies' then m.can_manage_companies
          when 'applicants' then m.can_applicants
          when 'team' then m.can_manage_team
          when 'customize_stages' then m.can_customize_stages
          when 'reports' then m.can_view_reports
          when 'diversity' then m.can_diversity
          else false
        end
    )
  end;
$function$;

create or replace function public.current_user_can_manage_team(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select auth.uid() is not null and not public.workspace_is_frozen(p_workspace_id) and (
    exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = auth.uid())
    or exists (
      select 1 from public.workspace_members m
      where m.workspace_id = p_workspace_id and m.user_id = auth.uid()
        and m.can_manage_team and public.workspace_has_active_subscription(p_workspace_id)
    )
  );
$function$;

create or replace function public.workspace_user_has_active_subscription(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select auth.uid() is not null
    and not public.workspace_is_frozen(p_workspace_id)
    and (
      exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = auth.uid())
      or public.workspace_user_is_member(p_workspace_id)
    )
    and public.workspace_has_active_subscription(p_workspace_id);
$function$;

-- 2) The limit of 5 counts only workspaces that are not scheduled for deletion.
create or replace function public.enforce_workspace_limit()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  c_max constant integer := 5;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('workspace-limit:' || new.owner_id::text, 0));
  if (select count(*) from public.workspaces w
       where w.owner_id = new.owner_id
         and not exists (select 1 from public.workspace_deletion_schedules s where s.workspace_id = w.id)) >= c_max then
    raise exception 'You can own up to 5 workspaces.' using errcode = '23514';
  end if;
  return new;
end;
$function$;

create or replace function public.current_user_can_create_workspace()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select public.current_auth_session_is_active()
    and (select count(*) from public.workspaces w
          where w.owner_id = (select auth.uid())
            and not exists (select 1 from public.workspace_deletion_schedules s where s.workspace_id = w.id)) < 5;
$function$;

-- 3) Public job pages of a frozen workspace are closed (the jobs themselves are not changed).
create or replace function public.get_published_flow(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select (case
    when jsonb_typeof(pf.snapshot -> 'nodes') = 'array' then
      jsonb_set(
        pf.snapshot,
        '{nodes}',
        coalesce(
          (select jsonb_agg(
             case when jsonb_typeof(n.node) = 'object' then ((n.node - 'autoFailOptions') - 'autoFailBelow') - 'autoFailAbove' else n.node end
             order by n.ord)
           from jsonb_array_elements(pf.snapshot -> 'nodes') with ordinality as n(node, ord)),
          '[]'::jsonb
        )
      )
    else pf.snapshot
  end) || jsonb_build_object('jobLanguage', f.interview_language, 'brandColor', c.primary_color)
  from public.published_flows pf
  join public.application_flows f
    on f.id = pf.flow_id
   and f.workspace_id = pf.workspace_id
  left join public.workspace_companies c
    on c.id = f.company_id
   and c.workspace_id = f.workspace_id
  where pf.id = p_token
    and f.publication_status = 'published'
    and f.active_published_flow_id = pf.id
    and public.flow_data_is_valid(f.flow_data)
    and public.workspace_has_active_subscription(pf.workspace_id)
    and not public.workspace_is_frozen(pf.workspace_id)
  limit 1;
$function$;

-- 4) Owner-only settings cannot change while frozen.
create or replace function public.rename_workspace(p_workspace_id uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_name text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null or not exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = auth.uid()) then
    raise exception 'Only the workspace owner can rename it.' using errcode = '42501';
  end if;
  perform public.assert_workspace_not_frozen(p_workspace_id);
  if char_length(v_name) < 1 or char_length(v_name) > 120 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Name the workspace with 1 to 120 characters.' using errcode = '22023';
  end if;
  update public.workspaces set name = v_name where id = p_workspace_id and owner_id = auth.uid();
  return jsonb_build_object('id', p_workspace_id, 'name', v_name);
end;
$function$;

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
  perform public.assert_workspace_not_frozen(p_workspace_id);
  if p_idle_minutes is not null and p_idle_minutes not in (30, 60, 120, 240, 480, 720) then
    raise exception 'Choose one of the listed times.' using errcode = '22023';
  end if;
  insert into public.workspace_session_settings (workspace_id, idle_timeout_minutes, updated_at, updated_by)
  values (p_workspace_id, p_idle_minutes, now(), auth.uid())
  on conflict (workspace_id) do update set idle_timeout_minutes = excluded.idle_timeout_minutes, updated_at = now(), updated_by = auth.uid();
  return jsonb_build_object('idleTimeoutMinutes', p_idle_minutes);
end;
$function$;

-- set_ai_settings is long; only its first check changes, so the guard is added to the live definition (the replaced text must exist once).
do $migration$
declare
  v_def text := pg_catalog.pg_get_functiondef('public.set_ai_settings(uuid, jsonb)'::regprocedure);
  v_old text := E'raise exception ''Only the owner of the workspace can change the AI settings.'' using errcode = ''42501'';\n  end if;\n';
  v_new text;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'set_ai_settings did not match the expected text';
  end if;
  v_new := replace(v_def, v_old, v_old || E'  perform public.assert_workspace_not_frozen(p_workspace_id);\n');
  execute v_new;
end;
$migration$;

-- 5) The owner cannot edit a frozen workspace row directly either.
drop policy if exists "workspace owner can update own workspace" on public.workspaces;
create policy "workspace owner can update own workspace" on public.workspaces
  for update to authenticated
  using (owner_id = (select auth.uid()) and not public.workspace_is_frozen(id))
  with check (owner_id = (select auth.uid()) and not public.workspace_is_frozen(id));
