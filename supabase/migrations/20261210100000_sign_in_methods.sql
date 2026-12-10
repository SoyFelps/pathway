-- Google sign-in, step 1 (plano-login-google.md, section 5.2).
-- 1. handle_new_user: an account created through Google gets its first and last name from what Google sends
--    (given_name / family_name, else full_name / name split at the first space) and NO automatic workspace:
--    Google does not tell us a workspace name, so the app asks for one on the first visit (decision D3).
--    An account created with e-mail and password works exactly as before.
-- 2. my_sign_in_methods(): tells the signed-in person only whether their account has a password and whether
--    Google is connected (two yes/no values about their own account), for the "Sign-in and security" card.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  workspace_name text;
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  first_part text;
  last_part text;
  whole_name text;
begin
  first_part := coalesce(nullif(btrim(meta ->> 'first_name'), ''), nullif(btrim(meta ->> 'given_name'), ''));
  last_part := coalesce(nullif(btrim(meta ->> 'last_name'), ''), nullif(btrim(meta ->> 'family_name'), ''));
  if first_part is null and last_part is null then
    whole_name := regexp_replace(btrim(coalesce(nullif(btrim(meta ->> 'full_name'), ''), meta ->> 'name', '')), '\s+', ' ', 'g');
    if whole_name <> '' then
      first_part := split_part(whole_name, ' ', 1);
      last_part := nullif(btrim(substr(whole_name, length(first_part) + 2)), '');
    end if;
  end if;
  insert into public.profiles (user_id, first_name, last_name)
  values (
    new.id,
    coalesce(nullif(btrim(left(coalesce(first_part, ''), 60)), ''), 'no'),
    coalesce(nullif(btrim(left(coalesce(last_part, ''), 60)), ''), 'name')
  )
  on conflict (user_id) do nothing;
  if meta ->> 'pathway_team_invite_pending' = 'true' then
    return new;
  end if;
  -- Created through Google (or any provider other than e-mail): no workspace yet, the app asks for its name.
  if coalesce(new.raw_app_meta_data ->> 'provider', 'email') <> 'email' then
    return new;
  end if;
  workspace_name := coalesce(nullif(trim(meta ->> 'workspace_name'), ''), 'My workspace');
  insert into public.workspaces (owner_id, name) values (new.id, workspace_name);
  return new;
end;
$function$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

create or replace function public.my_sign_in_methods()
returns table (has_password boolean, has_google boolean)
language sql
stable
security definer
set search_path to ''
as $function$
  select
    coalesce(u.encrypted_password, '') <> '' as has_password,
    exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'google') as has_google
  from auth.users u
  where u.id = auth.uid();
$function$;

revoke all on function public.my_sign_in_methods() from public, anon, authenticated;
grant execute on function public.my_sign_in_methods() to authenticated;
