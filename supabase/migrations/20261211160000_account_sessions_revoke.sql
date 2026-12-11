-- Signs an account out of every device when its deletion is scheduled (delete-account).
-- Supabase Auth refuses a logout for a banned user, and delete-account bans the account first, so the sessions are removed here,
-- which is what Auth's own global sign-out does (refresh tokens go with their session). Service role only.
create or replace function public.account_sessions_revoke(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from auth.sessions where user_id = p_user_id;
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.account_sessions_revoke(uuid) from public, anon, authenticated;
grant execute on function public.account_sessions_revoke(uuid) to service_role;
