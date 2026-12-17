-- Automatic rejection e-mail, owner rule 5 (2026-12-17): one e-mail per candidate card. A candidate who already received it and
-- comes back to Failed (moved out and in again) gets nothing new. A team cancel does not block a later decision.

create or replace function public.rejection_email_schedule(p_workspace_id uuid, p_flow_id uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid;
  v_language text;
begin
  select f.company_id, f.interview_language into v_company, v_language from public.application_flows f where f.id = p_flow_id;
  if v_company is null then return; end if;
  if not exists (select 1 from public.company_rejection_settings s where s.company_id = v_company and s.enabled) then return; end if;
  -- One e-mail per candidate card: once it was sent for this job and address, coming back to Failed schedules nothing.
  if exists (select 1 from public.rejection_emails r where r.flow_id = p_flow_id and r.candidate_email = lower(btrim(p_email)) and r.state = 'sent') then return; end if;
  insert into public.rejection_emails (workspace_id, flow_id, candidate_email, company_id, state, send_at, next_at, language)
  values (p_workspace_id, p_flow_id, lower(btrim(p_email)), v_company, 'pending', now() + interval '24 hours', now() + interval '24 hours',
          case when v_language in ('en', 'pt', 'es') then v_language else null end)
  on conflict (flow_id, candidate_email) where state = 'pending' do nothing;
end;
$$;
revoke all on function public.rejection_email_schedule(uuid, uuid, text) from public, anon, authenticated;
