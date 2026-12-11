-- Scheduled deletion, stage 3 (plano-exclusao-agendada.md, sections 3, 6 and 7): deleting the ACCOUNT gives 30 days to restore it.
-- The account is blocked (Supabase Auth ban) and every workspace it owns is frozen with the reason 'account' (stage 1 and 2 rules).
-- One row per scheduled account. Only the edge functions touch it (service role): delete-account writes it, account-restore restores it
-- from the e-mail link, billing-reconcile sends the reminder 3 days before and deletes the account once the date has come.
-- The restore link is stored only as a SHA-256 hash; a new link replaces the old one.
create table public.account_deletion_schedules (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null check (char_length(email) between 3 and 320),
  requested_at timestamptz not null default now(),
  delete_after timestamptz not null,
  restore_token_hash text check (restore_token_hash is null or restore_token_hash ~ '^[0-9a-f]{64}$'),
  restore_sent_at timestamptz,
  reminder_sent_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  last_error text check (last_error is null or char_length(last_error) <= 500),
  check (delete_after > requested_at)
);
create index account_deletion_schedules_due_idx on public.account_deletion_schedules (delete_after);
create index account_deletion_schedules_email_idx on public.account_deletion_schedules (lower(email));
create unique index account_deletion_schedules_token_idx on public.account_deletion_schedules (restore_token_hash) where restore_token_hash is not null;
alter table public.account_deletion_schedules enable row level security;
revoke all on table public.account_deletion_schedules from public, anon, authenticated;
grant all on table public.account_deletion_schedules to service_role;

-- Restore: removes the account schedule and unfreezes the workspaces frozen BECAUSE of the account (reason 'account'). A workspace the owner
-- had deleted on its own (reason 'workspace') keeps its own date. No limit check: these workspaces counted in the limit of 5 before the
-- account was scheduled, and a blocked account cannot create new ones. Returns the workspaces whose subscription was renewing before.
create or replace function public.account_deletion_restore(p_user_id uuid)
returns table(workspace_id uuid, restore_renewal boolean)
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not exists (select 1 from public.account_deletion_schedules a where a.user_id = p_user_id) then
    return;
  end if;
  delete from public.account_deletion_schedules a where a.user_id = p_user_id;
  return query
    with gone as (
      delete from public.workspace_deletion_schedules s
       using public.workspaces w
       where s.workspace_id = w.id and w.owner_id = p_user_id and s.reason = 'account'
      returning s.workspace_id as gone_workspace_id, s.restore_renewal as gone_renewal
    )
    select gone.gone_workspace_id, gone.gone_renewal from gone;
end;
$function$;
revoke all on function public.account_deletion_restore(uuid) from public, anon, authenticated;
grant execute on function public.account_deletion_restore(uuid) to service_role;

-- What the daily job (billing-reconcile) has to do with scheduled accounts: the reminder 3 days before, and the final deletion once the date has come.
create or replace function public.account_deletions_due()
returns table(user_id uuid, email text, delete_after timestamptz, kind text)
language sql
stable
security definer
set search_path to ''
as $function$
  select a.user_id, a.email, a.delete_after, 'final'
    from public.account_deletion_schedules a
   where a.delete_after <= now()
  union all
  select a.user_id, a.email, a.delete_after, 'reminder'
    from public.account_deletion_schedules a
   where a.reminder_sent_at is null
     and a.delete_after > now()
     and a.delete_after - interval '3 days' <= now()
  order by 3;
$function$;
revoke all on function public.account_deletions_due() from public, anon, authenticated;
grant execute on function public.account_deletions_due() to service_role;
