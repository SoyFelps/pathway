-- Microsoft sign-in (plano-login-microsoft.md, section 4.2).
-- handle_new_user needs NO change: since sign_in_methods (2026-12-10) any account created through a provider other than
-- e-mail (Google, Microsoft = 'azure') gets no automatic workspace, and its name comes from given_name / family_name or
-- from "name" split at the first space (a personal Microsoft account sends only "name").
-- my_sign_in_methods(): now also tells whether Microsoft is connected. The result gains a column, so the function is dropped
-- and created again with the same grants (signed-in people only). Readers of the old two columns keep working.

drop function if exists public.my_sign_in_methods();

create function public.my_sign_in_methods()
returns table (has_password boolean, has_google boolean, has_microsoft boolean)
language sql
stable
security definer
set search_path to ''
as $function$
  select
    coalesce(u.encrypted_password, '') <> '' as has_password,
    exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'google') as has_google,
    exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'azure') as has_microsoft
  from auth.users u
  where u.id = auth.uid();
$function$;

revoke all on function public.my_sign_in_methods() from public, anon, authenticated;
grant execute on function public.my_sign_in_methods() to authenticated;
