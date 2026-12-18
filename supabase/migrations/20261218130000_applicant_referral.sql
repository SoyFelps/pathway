-- Referrals (owner decision 2026-12-18): someone on the hiring team records who referred a candidate, with the referrer's name and
-- (optionally) e-mail. The referral is a special team comment: it shows in the candidate's comments with a stronger border and the
-- candidate's card gets a "Referral: Yes" line. One referral per candidate (same job + e-mail); deleting the comment removes it
-- (same rule as any comment: its author or the workspace owner). Nothing is sent to the referrer.
-- A referral link for employees is planned for later; this only stores what the team confirmed by itself.

alter table public.applicant_comments
  add column kind text not null default 'comment' check (kind in ('comment', 'referral')),
  add column referrer_name text check (referrer_name is null or char_length(referrer_name) between 1 and 200),
  add column referrer_email text check (referrer_email is null or char_length(referrer_email) between 3 and 254),
  add constraint applicant_comments_referral_fields check (kind = 'referral' and referrer_name is not null or kind = 'comment' and referrer_name is null and referrer_email is null);

create unique index applicant_comments_one_referral_idx on public.applicant_comments (flow_id, candidate_email) where kind = 'referral';

create or replace function public.add_applicant_referral(p_flow_id uuid, p_candidate_email text, p_referrer_name text, p_referrer_email text default null)
returns public.applicant_comments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace uuid;
  v_email text := lower(btrim(coalesce(p_candidate_email, '')));
  v_name text := regexp_replace(btrim(coalesce(p_referrer_name, '')), '\s+', ' ', 'g');
  v_ref_email text := nullif(lower(btrim(coalesce(p_referrer_email, ''))), '');
  v_author text;
  v_row public.applicant_comments;
begin
  select f.workspace_id into v_workspace from public.application_flows f where f.id = p_flow_id;
  if auth.uid() is null or v_workspace is null or not public.workspace_user_has_permission(v_workspace, 'applicants') then
    raise exception 'You do not have access to applicants in this workspace.' using errcode = '42501';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 200 then
    raise exception 'Enter the name of the person who referred the candidate.' using errcode = '22023';
  end if;
  if v_ref_email is not null and (char_length(v_ref_email) > 254 or v_ref_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
    raise exception 'Enter a valid e-mail address for the person who referred the candidate.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.applicants a where a.flow_id = p_flow_id and lower(btrim(a.candidate_email)) = v_email) then
    raise exception 'Candidate not found.' using errcode = '22023';
  end if;
  if exists (select 1 from public.applicant_comments c where c.flow_id = p_flow_id and c.candidate_email = v_email and c.kind = 'referral') then
    raise exception 'This candidate already has a referral. Delete it first to change it.' using errcode = '23505';
  end if;
  select coalesce(nullif(btrim(p.first_name || ' ' || p.last_name), ''), u.email::text, 'Team member')
  into v_author
  from auth.users u left join public.profiles p on p.user_id = u.id
  where u.id = auth.uid();
  -- The body keeps a plain English line for anything that reads comments as text; the app shows its own translated line.
  insert into public.applicant_comments (workspace_id, flow_id, candidate_email, author_id, author_name, body, kind, referrer_name, referrer_email)
  values (v_workspace, p_flow_id, v_email, auth.uid(), coalesce(v_author, 'Team member'),
    left('Referred by ' || v_name || coalesce(', e-mail ' || v_ref_email, ''), 2000), 'referral', v_name, v_ref_email)
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.add_applicant_referral(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.add_applicant_referral(uuid, text, text, text) to authenticated, service_role;
