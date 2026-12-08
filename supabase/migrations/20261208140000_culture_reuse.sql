-- Culture fit: reuse of a candidate's answers for 6 months (owner decision 2026-12-08, same idea as the behavioral profile).
--  * culture_answer_profiles: the candidate's ANSWERS to the culture questionnaire (the ordering of the 36 statements), kept by NELLIO (no
--    workspace, no company) only when the candidate ticks the consent box before sending. Another company's culture test can then use them:
--    the result is computed against THAT company's culture. A newer answer replaces the older one; a reuse never extends the 6 months.
--    Deleted when it expires (in the kick) or on request (culture_answer_profile_erase). Service role only: no browser ever reads it.
--  * culture_tests.reused_from_completed_at: when the answers came from that saved copy, the date of the questionnaire they came from
--    (never which company or job). Event kind 'reused'.
-- Rollback:
--   drop function public.culture_answer_profile_erase(text); drop table public.culture_answer_profiles;
--   alter table public.culture_tests drop column reused_from_completed_at; (and put back the previous culture_test_kick and the kind check)

-- 1. The candidate's saved answers
create table public.culture_answer_profiles (
  email text primary key check (char_length(email) between 3 and 254 and email = lower(btrim(email))),
  statement_set text not null check (statement_set in ('v1')),
  -- the five steps of the funnel (statement ids only)
  answers jsonb not null check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) <= 4000),
  completed_at timestamptz not null,
  expires_at timestamptz not null,
  consented_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index culture_answer_profiles_expires_idx on public.culture_answer_profiles (expires_at);
create trigger culture_answer_profiles_set_updated_at before update on public.culture_answer_profiles for each row execute function public.set_updated_at();
alter table public.culture_answer_profiles enable row level security;
revoke all on public.culture_answer_profiles from public, anon, authenticated;
grant all on public.culture_answer_profiles to service_role;
comment on table public.culture_answer_profiles is 'Culture questionnaire answers kept by Nellio (not by a company) with the candidate''s consent, reusable for 6 months. Service role only.';

-- 2. Where a test's answers came from
alter table public.culture_tests add column reused_from_completed_at timestamptz;
grant select (reused_from_completed_at) on public.culture_tests to authenticated;

alter table public.culture_test_events drop constraint culture_test_events_kind_check;
alter table public.culture_test_events add constraint culture_test_events_kind_check
  check (kind in ('sent', 'resent', 'reminder', 'started', 'completed', 'reused', 'expired', 'cancelled', 'blocked'));

-- 3. Erasure at the candidate's request (by hand for now). Returns true when one was deleted.
create or replace function public.culture_answer_profile_erase(p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_found boolean;
begin
  delete from public.culture_answer_profiles where email = lower(btrim(coalesce(p_email, '')));
  get diagnostics v_found = row_count;
  return v_found;
end;
$$;
revoke all on function public.culture_answer_profile_erase(text) from public, anon, authenticated;
grant execute on function public.culture_answer_profile_erase(text) to service_role;

-- 4. The kick now also deletes expired saved answers.
create or replace function public.culture_test_kick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_row record;
begin
  for v_row in
    update public.culture_tests t set state = 'expired'
     where t.state in ('invited', 'started') and t.expires_at < now()
    returning t.id, t.workspace_id
  loop
    insert into public.culture_test_events (test_id, workspace_id, kind, actor) values (v_row.id, v_row.workspace_id, 'expired', 'system');
  end loop;
  update public.culture_raters r set state = 'expired' where r.state in ('invited', 'started') and r.expires_at < now();
  delete from public.culture_answer_profiles where expires_at < now();

  select value into v_url from public.candidate_interview_settings where key = 'culture_test_worker_url';
  if v_url is null or v_url = '' then return; end if;
  if not public.culture_test_work_pending() then return; end if;
  perform net.http_post(url := v_url, headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"action": "tick"}'::jsonb);
end;
$$;
revoke all on function public.culture_test_kick() from public, anon, authenticated;
grant execute on function public.culture_test_kick() to service_role;
