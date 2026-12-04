-- Companies permission (2026-12-04, owner decision): who can create, edit and delete companies (and their logos) is now a team
-- permission of its own, "Companies", separate from "Jobs" (can_flows).
--  * workspace_members / workspace_invitations get can_manage_companies (default true, like the other permissions except Diversity).
--    Existing members and pending invitations get the value they have today for Jobs, so nobody gains or loses anything at the release.
--  * Writing a company (insert, update, delete, logo upload and delete, the two rename/profile functions and delete_workspace_company)
--    needs 'companies'. READING companies stays open to 'flows' as well, because the job editor needs the list to pick a company.
--  * The owner always has every permission. Every function below is the live definition (identical in production and staging on
--    2026-12-04) plus the new permission.
-- Rollback: put the old definitions back from the previous migrations (20261109120000_workspace_plans.sql, 20261103100000_company_primary_color.sql,
-- 20261105... for the lists) and drop the two columns.

-- 1) Permission ---------------------------------------------------------------------------------------------------
alter table public.workspace_members add column if not exists can_manage_companies boolean not null default true;
alter table public.workspace_invitations add column if not exists can_manage_companies boolean not null default true;
update public.workspace_members set can_manage_companies = can_flows;
update public.workspace_invitations set can_manage_companies = can_flows;

create or replace function public.workspace_user_has_permission(p_workspace_id uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when auth.uid() is null then false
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

-- 2) Table policies: read = Jobs or Companies, write = Companies -------------------------------------------------------
drop policy if exists "workspace flow managers can read companies" on public.workspace_companies;
create policy "workspace flow managers can read companies" on public.workspace_companies for select to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'flows') or public.workspace_user_has_permission(workspace_id, 'companies'));

drop policy if exists "workspace flow managers can create companies" on public.workspace_companies;
create policy "workspace flow managers can create companies" on public.workspace_companies for insert to authenticated
  with check (created_by = (select auth.uid()) and public.workspace_user_has_permission(workspace_id, 'companies'));

drop policy if exists "workspace flow managers can attach company logos" on public.workspace_companies;
create policy "workspace flow managers can attach company logos" on public.workspace_companies for update to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'companies'))
  with check (public.workspace_user_has_permission(workspace_id, 'companies'));

drop policy if exists "workspace flow managers can delete companies" on public.workspace_companies;
create policy "workspace flow managers can delete companies" on public.workspace_companies for delete to authenticated
  using (public.workspace_user_has_permission(workspace_id, 'companies'));

drop policy if exists "workspace flow managers can upload company logos" on storage.objects;
create policy "workspace flow managers can upload company logos" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'company-logos'
    and exists (
      select 1 from public.workspace_companies c
      where c.workspace_id::text = (storage.foldername(objects.name))[1]
        and c.id::text = (storage.foldername(objects.name))[2]
        and objects.name ~ ('^' || c.workspace_id::text || '/' || c.id::text || '/logo(-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?\.(png|jpg|webp)$')
        and public.workspace_user_has_permission(c.workspace_id, 'companies')
    )
  );

drop policy if exists "workspace flow managers can delete company logos" on storage.objects;
create policy "workspace flow managers can delete company logos" on storage.objects for delete to authenticated
  using (
    bucket_id = 'company-logos'
    and exists (
      select 1 from public.workspace_companies c
      where c.workspace_id::text = (storage.foldername(objects.name))[1]
        and c.id::text = (storage.foldername(objects.name))[2]
        and objects.name ~ ('^' || c.workspace_id::text || '/' || c.id::text || '/logo(-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?\.(png|jpg|webp)$')
        and public.workspace_user_has_permission(c.workspace_id, 'companies')
    )
  );

-- 3) Company functions: 'flows' becomes 'companies' ---------------------------------------------------------------
create or replace function public.delete_workspace_company(p_company_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_workspace_id uuid;
begin
  select workspace_id into v_workspace_id
  from public.workspace_companies
  where id = p_company_id
  for update;
  if not found then
    raise exception 'This company no longer exists.' using errcode = 'P0002';
  end if;
  if not public.workspace_user_has_permission(v_workspace_id, 'companies') then
    raise exception 'You do not have permission to delete this company.' using errcode = '42501';
  end if;
  if exists (select 1 from public.application_flows where company_id = p_company_id) then
    raise exception 'Delete the company-linked flows before deleting this company.' using errcode = '23514';
  end if;

  delete from public.workspace_companies where id = p_company_id and workspace_id = v_workspace_id;
  return found;
end;
$function$;

create or replace function public.update_workspace_company_profile(p_company_id uuid, p_name text, p_description text, p_logo_path text, p_primary_color text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_company public.workspace_companies%rowtype;
  v_profile jsonb;
  v_color text := nullif(lower(btrim(coalesce(p_primary_color, ''))), '');
begin
  if v_user_id is null then
    raise exception 'Sign in to edit this company.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 120 then
    raise exception 'Enter a company name (up to 120 characters).' using errcode = '23514';
  end if;
  if char_length(btrim(coalesce(p_description, ''))) not between 1 and 3000 then
    raise exception 'Enter a company description (up to 3,000 characters).' using errcode = '23514';
  end if;
  if v_color is not null and v_color !~ '^#[0-9a-f]{6}$' then
    raise exception 'Choose a valid primary colour.' using errcode = '23514';
  end if;

  select * into v_company
  from public.workspace_companies
  where id = p_company_id
  for update;
  if not found then
    raise exception 'This company no longer exists.' using errcode = 'P0002';
  end if;
  if not public.workspace_user_has_permission(v_company.workspace_id, 'companies') then
    raise exception 'You do not have permission to edit this company.' using errcode = '42501';
  end if;

  if p_logo_path is not null then
    if p_logo_path !~ ('^' || v_company.workspace_id::text || '/' || v_company.id::text || '/logo(-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?\.(png|jpg|webp)$')
       or not exists (
         select 1 from storage.objects
         where bucket_id = 'company-logos' and name = p_logo_path
       ) then
      raise exception 'The selected company logo could not be verified.' using errcode = '23514';
    end if;
  end if;

  update public.workspace_companies
  set name = btrim(p_name), description = btrim(p_description), logo_path = p_logo_path, primary_color = v_color
  where id = p_company_id
  returning * into v_company;

  v_profile := jsonb_build_object(
    'id', v_company.id,
    'name', v_company.name,
    'description', v_company.description,
    'logoPath', v_company.logo_path
  );

  update public.application_flows f
  set company_name = v_company.name,
      flow_data = jsonb_set(
        jsonb_set(coalesce(f.flow_data, '{}'::jsonb), '{companyName}', to_jsonb(v_company.name), true),
        '{companyProfile}', v_profile, true
      ),
      published_at = case when f.publication_status = 'published' and f.active_published_flow_id is not null then now() else f.published_at end
  where f.company_id = v_company.id
    and f.workspace_id = v_company.workspace_id;

  update public.published_flows pf
  set snapshot = jsonb_set(
    jsonb_set(pf.snapshot, '{companyName}', to_jsonb(v_company.name), true),
    '{companyProfile}', v_profile, true
  )
  from public.application_flows f
  where f.company_id = v_company.id
    and f.workspace_id = v_company.workspace_id
    and f.publication_status = 'published'
    and f.active_published_flow_id = pf.id
    and pf.flow_id = f.id
    and pf.workspace_id = f.workspace_id;

  return jsonb_build_object(
    'id', v_company.id,
    'workspace_id', v_company.workspace_id,
    'name', v_company.name,
    'description', v_company.description,
    'logo_path', v_company.logo_path,
    'primary_color', v_company.primary_color,
    'created_at', v_company.created_at
  );
end;
$function$;

-- The old four-argument overload (before the company colour) had the same check; it only needs the new permission name.
create or replace function public.update_workspace_company_profile(p_company_id uuid, p_name text, p_description text, p_logo_path text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_company public.workspace_companies%rowtype;
  v_profile jsonb;
begin
  if v_user_id is null then
    raise exception 'Sign in to edit this company.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 120 then
    raise exception 'Enter a company name (up to 120 characters).' using errcode = '23514';
  end if;
  if char_length(btrim(coalesce(p_description, ''))) not between 1 and 3000 then
    raise exception 'Enter a company description (up to 3,000 characters).' using errcode = '23514';
  end if;

  select * into v_company
  from public.workspace_companies
  where id = p_company_id
  for update;
  if not found then
    raise exception 'This company no longer exists.' using errcode = 'P0002';
  end if;
  if not public.workspace_user_has_permission(v_company.workspace_id, 'companies') then
    raise exception 'You do not have permission to edit this company.' using errcode = '42501';
  end if;

  if p_logo_path is not null then
    if p_logo_path !~ ('^' || v_company.workspace_id::text || '/' || v_company.id::text || '/logo(-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?\.(png|jpg|webp)$')
       or not exists (
         select 1 from storage.objects
         where bucket_id = 'company-logos' and name = p_logo_path
       ) then
      raise exception 'The selected company logo could not be verified.' using errcode = '23514';
    end if;
  end if;

  update public.workspace_companies
  set name = btrim(p_name), description = btrim(p_description), logo_path = p_logo_path
  where id = p_company_id
  returning * into v_company;

  v_profile := jsonb_build_object(
    'id', v_company.id,
    'name', v_company.name,
    'description', v_company.description,
    'logoPath', v_company.logo_path
  );

  update public.application_flows f
  set company_name = v_company.name,
      flow_data = jsonb_set(
        jsonb_set(coalesce(f.flow_data, '{}'::jsonb), '{companyName}', to_jsonb(v_company.name), true),
        '{companyProfile}', v_profile, true
      ),
      published_at = case when f.publication_status = 'published' and f.active_published_flow_id is not null then now() else f.published_at end
  where f.company_id = v_company.id
    and f.workspace_id = v_company.workspace_id;

  update public.published_flows pf
  set snapshot = jsonb_set(
    jsonb_set(pf.snapshot, '{companyName}', to_jsonb(v_company.name), true),
    '{companyProfile}', v_profile, true
  )
  from public.application_flows f
  where f.company_id = v_company.id
    and f.workspace_id = v_company.workspace_id
    and f.publication_status = 'published'
    and f.active_published_flow_id = pf.id
    and pf.flow_id = f.id
    and pf.workspace_id = f.workspace_id;

  return jsonb_build_object(
    'id', v_company.id,
    'workspace_id', v_company.workspace_id,
    'name', v_company.name,
    'description', v_company.description,
    'logo_path', v_company.logo_path,
    'created_at', v_company.created_at
  );
end;
$function$;

-- 4) Invitations and permission updates carry the new flag --------------------------------------------------------
-- p_can_manage_companies is optional everywhere: an older caller that does not send it keeps working (invitations default to ON,
-- permission updates leave the current value untouched).
drop function if exists public.create_team_invitation(uuid, text, text, text, boolean, boolean, boolean, boolean, boolean, boolean);

create or replace function public.create_team_invitation(
  p_workspace_id uuid, p_email text, p_token_hash text, p_encrypted_token text,
  p_can_flows boolean default true, p_can_applicants boolean default true, p_can_manage_team boolean default true,
  p_can_customize_stages boolean default true, p_can_view_reports boolean default true, p_can_diversity boolean default false,
  p_can_manage_companies boolean default true
)
returns table (invitation_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  actor uuid := auth.uid();
  normalized_email text := lower(trim(p_email));
  seat_count integer;
  workspace_owner uuid;
begin
  if actor is null then raise exception 'Sign in to invite a team member.' using errcode = '42501'; end if;
  if normalized_email is null or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(normalized_email) > 254 then
    raise exception 'Enter a valid email address.' using errcode = '22023';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid invitation token.' using errcode = '22023'; end if;
  if p_encrypted_token is null or p_encrypted_token !~ '^v1[.][A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{107}$' then
    raise exception 'Invalid encrypted invitation token.' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(normalized_email, 0));

  select w.owner_id into workspace_owner from public.workspaces w where w.id = p_workspace_id for update;
  if workspace_owner is null or not public.current_user_can_manage_team(p_workspace_id) then
    raise exception 'You do not have permission to manage this team.' using errcode = '42501';
  end if;
  if not public.workspace_has_active_subscription(p_workspace_id) then
    raise exception 'An active plan is required to add team members.' using errcode = '42501';
  end if;
  if normalized_email = (select lower(u.email) from auth.users u where u.id = workspace_owner) then
    raise exception 'The workspace owner is already part of this team.' using errcode = '22023';
  end if;
  if exists (
    select 1 from auth.users u
    join public.workspace_members m on m.user_id = u.id
    where lower(u.email) = normalized_email and m.workspace_id = p_workspace_id
  ) then
    raise exception 'That person is already a member of this workspace.' using errcode = '23505';
  end if;
  update public.workspace_invitations as wi set status = 'expired'
  where wi.workspace_id = p_workspace_id and lower(wi.invited_email) = normalized_email
    and wi.status = 'pending' and wi.expires_at <= now();
  if exists (select 1 from public.workspace_invitations i where i.workspace_id = p_workspace_id and lower(i.invited_email) = normalized_email and i.status = 'pending' and i.expires_at > now()) then
    raise exception 'An invitation for this email is already pending.' using errcode = '23505';
  end if;
  select (select count(*) from public.workspace_members m where m.workspace_id = p_workspace_id)
       + (select count(*) from public.workspace_invitations i where i.workspace_id = p_workspace_id and i.status = 'pending' and i.expires_at > now())
    into seat_count;
  if seat_count >= public.plan_seat_limit(public.workspace_plan(p_workspace_id)) then raise exception 'This workspace already uses all the team member seats of its plan.' using errcode = '23514'; end if;

  return query
  insert into public.workspace_invitations as i (
    workspace_id, invited_email, token_hash, encrypted_token, can_flows, can_applicants, can_manage_team, can_customize_stages, can_view_reports, can_diversity, can_manage_companies, invited_by
  ) values (
    p_workspace_id, normalized_email, p_token_hash, p_encrypted_token,
    coalesce(p_can_flows, true), coalesce(p_can_applicants, true), coalesce(p_can_manage_team, true), coalesce(p_can_customize_stages, true), coalesce(p_can_view_reports, true), coalesce(p_can_diversity, false), coalesce(p_can_manage_companies, true), actor
  ) returning i.id, i.expires_at;
end;
$function$;
revoke all on function public.create_team_invitation(uuid, text, text, text, boolean, boolean, boolean, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.create_team_invitation(uuid, text, text, text, boolean, boolean, boolean, boolean, boolean, boolean, boolean) to authenticated, service_role;

create or replace function public.accept_team_invitation(p_token_hash text)
returns table (workspace_id uuid, workspace_name text, can_flows boolean, can_applicants boolean, can_manage_team boolean)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  actor uuid := auth.uid();
  actor_email text;
  actor_email_verified boolean;
  invitation public.workspace_invitations%rowtype;
  seat_count integer;
begin
  if actor is null then raise exception 'Sign in to accept this invitation.' using errcode = '42501'; end if;
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then raise exception 'This invitation link is invalid.' using errcode = '22023'; end if;
  select lower(u.email), u.email_confirmed_at is not null into actor_email, actor_email_verified
  from auth.users u where u.id = actor;
  if actor_email is null or actor_email_verified is not true then
    raise exception 'Confirm the invited email address before joining this workspace.' using errcode = '42501';
  end if;

  select i.* into invitation from public.workspace_invitations i where i.token_hash = p_token_hash for update;
  if not found or invitation.status <> 'pending' or invitation.expires_at <= now() then
    if found and invitation.status = 'pending' and invitation.expires_at <= now() then
      update public.workspace_invitations set status = 'expired' where id = invitation.id;
    end if;
    raise exception 'This invitation has expired, been revoked, or was already used.' using errcode = '22023';
  end if;
  if lower(invitation.invited_email) <> actor_email then
    raise exception 'Sign in or create an account with the email address this invitation was sent to.' using errcode = '42501';
  end if;
  perform 1 from public.workspaces w where w.id = invitation.workspace_id for update;
  if not public.workspace_has_active_subscription(invitation.workspace_id) then
    raise exception 'This workspace no longer has an active plan. Ask its owner to restore it before accepting.' using errcode = '42501';
  end if;
  if exists (select 1 from public.workspaces w where w.id = invitation.workspace_id and w.owner_id = actor)
     or exists (select 1 from public.workspace_members m where m.workspace_id = invitation.workspace_id and m.user_id = actor) then
    raise exception 'You already belong to this workspace.' using errcode = '23505';
  end if;
  select count(*) into seat_count from public.workspace_members m where m.workspace_id = invitation.workspace_id;
  if seat_count >= public.plan_seat_limit(public.workspace_plan(invitation.workspace_id)) then raise exception 'This workspace no longer has an available member seat.' using errcode = '23514'; end if;

  insert into public.workspace_members (workspace_id, user_id, member_email, can_flows, can_applicants, can_manage_team, can_customize_stages, can_view_reports, can_diversity, can_manage_companies, invited_by)
  values (invitation.workspace_id, actor, actor_email, invitation.can_flows, invitation.can_applicants, invitation.can_manage_team, invitation.can_customize_stages, invitation.can_view_reports, invitation.can_diversity, invitation.can_manage_companies, invitation.invited_by);
  update public.workspace_invitations set status = 'accepted', accepted_user_id = actor, accepted_at = now() where id = invitation.id;
  update public.profiles set last_workspace_id = invitation.workspace_id where user_id = actor;
  return query select w.id, w.name, invitation.can_flows, invitation.can_applicants, invitation.can_manage_team
    from public.workspaces w where w.id = invitation.workspace_id;
end;
$function$;

drop function if exists public.update_team_member_permissions(uuid, uuid, boolean, boolean, boolean, boolean, boolean, boolean);

create or replace function public.update_team_member_permissions(
  p_workspace_id uuid, p_member_id uuid, p_can_flows boolean, p_can_applicants boolean, p_can_manage_team boolean,
  p_can_customize_stages boolean default null, p_can_view_reports boolean default null, p_can_diversity boolean default null,
  p_can_manage_companies boolean default null
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.current_user_can_manage_team(p_workspace_id) then
    raise exception 'You do not have permission to manage this team.' using errcode = '42501';
  end if;
  update public.workspace_members set
    can_flows = coalesce(p_can_flows, false),
    can_applicants = coalesce(p_can_applicants, false),
    can_manage_team = coalesce(p_can_manage_team, false),
    can_customize_stages = coalesce(p_can_customize_stages, can_customize_stages),
    can_view_reports = coalesce(p_can_view_reports, can_view_reports),
    can_diversity = coalesce(p_can_diversity, can_diversity),
    can_manage_companies = coalesce(p_can_manage_companies, can_manage_companies)
  where workspace_id = p_workspace_id and user_id = p_member_id;
  if not found then raise exception 'Team member not found. The workspace owner cannot be removed.' using errcode = '22023'; end if;
  return true;
end;
$function$;
revoke all on function public.update_team_member_permissions(uuid, uuid, boolean, boolean, boolean, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.update_team_member_permissions(uuid, uuid, boolean, boolean, boolean, boolean, boolean, boolean, boolean) to authenticated, service_role;

-- 5) The two lists the app reads ---------------------------------------------------------------------------------------
drop function if exists public.list_my_workspaces();

create or replace function public.list_my_workspaces()
returns table (workspace_id uuid, name text, created_at timestamptz, is_owner boolean, is_last boolean, premium_active boolean, can_flows boolean, can_applicants boolean, can_manage_team boolean, can_customize_stages boolean, can_view_reports boolean, can_diversity boolean, plan text, can_manage_companies boolean)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if auth.uid() is null then raise exception 'Sign in to see your workspaces.' using errcode = '42501'; end if;
  return query
    select w.id, w.name, w.created_at, true, coalesce(p.last_workspace_id = w.id, false), public.workspace_has_active_subscription(w.id),
           true, true, true, true, true, true, public.workspace_plan(w.id), true
    from public.workspaces w left join public.profiles p on p.user_id = auth.uid()
    where w.owner_id = auth.uid()
    union all
    select w.id, w.name, w.created_at, false, coalesce(p.last_workspace_id = w.id, false), public.workspace_has_active_subscription(w.id),
           m.can_flows, m.can_applicants, m.can_manage_team, m.can_customize_stages, m.can_view_reports, m.can_diversity, public.workspace_plan(w.id), m.can_manage_companies
    from public.workspace_members m
    join public.workspaces w on w.id = m.workspace_id
    left join public.profiles p on p.user_id = auth.uid()
    where m.user_id = auth.uid()
    order by 3, 1;
end;
$function$;
revoke all on function public.list_my_workspaces() from public, anon;
grant execute on function public.list_my_workspaces() to authenticated, service_role;

drop function if exists public.list_team_overview(uuid);

create or replace function public.list_team_overview(p_workspace_id uuid)
returns table (user_id uuid, email text, is_owner boolean, can_flows boolean, can_applicants boolean, can_manage_team boolean, member_since timestamptz, first_name text, last_name text, can_customize_stages boolean, can_view_reports boolean, can_diversity boolean, can_manage_companies boolean)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if auth.uid() is null
     or not (
       exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = auth.uid())
       or exists (select 1 from public.workspace_members m where m.workspace_id = p_workspace_id and m.user_id = auth.uid())
     ) then
    raise exception 'You do not have access to this workspace.' using errcode = '42501';
  end if;
  return query
    select w.owner_id, u.email::text, true, true, true, true, w.created_at, coalesce(p.first_name, 'no'), coalesce(p.last_name, 'name'), true, true, true, true
    from public.workspaces w
    join auth.users u on u.id = w.owner_id
    left join public.profiles p on p.user_id = w.owner_id
    where w.id = p_workspace_id
    union all
    select m.user_id, m.member_email, false, m.can_flows, m.can_applicants, m.can_manage_team, m.created_at, coalesce(p.first_name, 'no'), coalesce(p.last_name, 'name'), m.can_customize_stages, m.can_view_reports, m.can_diversity, m.can_manage_companies
    from public.workspace_members m
    left join public.profiles p on p.user_id = m.user_id
    where m.workspace_id = p_workspace_id
    order by 3 desc, 7;
end;
$function$;
revoke all on function public.list_team_overview(uuid) from public, anon;
grant execute on function public.list_team_overview(uuid) to authenticated, service_role;
