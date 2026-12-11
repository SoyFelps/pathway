-- Account deletion is confirmed by a code sent to the account's e-mail (owner decision, 2026-12-11): the same way for every account,
-- with or without a password, Google or Microsoft. One pending code per account; only its SHA-256 is stored (never the code), with an
-- expiry, the number of wrong tries and when it was sent (to space out new codes). Only the delete-account function (service role)
-- touches this table; the browser roles have no access at all.
create table public.account_deletion_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  attempts smallint not null default 0 check (attempts >= 0),
  sent_at timestamptz not null default now()
);

alter table public.account_deletion_codes enable row level security;
revoke all on table public.account_deletion_codes from public, anon, authenticated;
grant all on table public.account_deletion_codes to service_role;
