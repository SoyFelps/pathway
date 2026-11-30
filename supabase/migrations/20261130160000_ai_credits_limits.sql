-- AI credits, Phase 3: the limits start to apply (owner decisions 2026-11-30; plano-creditos-ia.md).
--  * ai_interviews.blocked_reason accepts two new reasons: 'no_credits' (the period's credits are used up) and 'ai_disabled' (the owner turned AI, or AI
--    interviews, off). The interview waits as "blocked" like the other reasons, but a blocked row with one of these two is NOT sent again by itself
--    when credits come back: the team clicks "Check again now" (owner decision: avoids spending a fresh month on candidates nobody remembers).
--  * get_ai_credit_summary also returns `canUse` (per feature), so the screens can switch things off with the real reason. Still numbers and switches only.
--  * candidate_interviews: the Transcription and Minutes switches can only be turned ON when the workspace may use AI for meetings. A new interview is
--    made with both ON by default; without credits (or with meetings turned off) the database makes them OFF, whatever the browser or the interviews
--    function sends. An interview that already has them ON and is only edited keeps them (the meetings function decides again when the room opens).
--    If the check itself fails, the interview is saved as sent (a problem here must never stop an interview from being scheduled).
--
-- To undo: drop trigger if exists candidate_interviews_ai_switches on public.candidate_interviews; drop function if exists public.candidate_interview_ai_switches();
--   restore the old blocked_reason check (see 20261104210000_interview_language.sql) and get_ai_credit_summary (20261130130000_ai_credits.sql).

alter table public.ai_interviews drop constraint if exists ai_interviews_blocked_reason_check;
alter table public.ai_interviews add constraint ai_interviews_blocked_reason_check
  check (blocked_reason in ('no_questions', 'no_plan', 'no_company_name', 'no_language', 'no_credits', 'ai_disabled'));

create or replace function public.get_ai_credit_summary(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not public.workspace_user_has_active_subscription(p_workspace_id) then
    raise exception 'You do not have access to this workspace.' using errcode = '42501';
  end if;
  return public.ai_credit_status(p_workspace_id);
end;
$function$;
revoke all on function public.get_ai_credit_summary(uuid) from public, anon;
grant execute on function public.get_ai_credit_summary(uuid) to authenticated;

create or replace function public.candidate_interview_ai_switches()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_wants_transcript boolean;
  v_wants_minutes boolean;
  v_can boolean;
begin
  v_wants_transcript := new.transcription_enabled is true and (tg_op = 'INSERT' or old.transcription_enabled is not true);
  v_wants_minutes := new.minutes_enabled is true and (tg_op = 'INSERT' or old.minutes_enabled is not true);
  if not (v_wants_transcript or v_wants_minutes) then
    return new;
  end if;
  begin
    v_can := coalesce((public.ai_credit_status(new.workspace_id) #>> '{canUse,meetings}')::boolean, false);
  exception when others then
    return new;
  end;
  if not v_can then
    if v_wants_transcript then new.transcription_enabled := false; end if;
    if v_wants_minutes then new.minutes_enabled := false; end if;
  end if;
  return new;
end;
$function$;
revoke all on function public.candidate_interview_ai_switches() from public, anon, authenticated;
grant execute on function public.candidate_interview_ai_switches() to service_role;

drop trigger if exists candidate_interviews_ai_switches on public.candidate_interviews;
create trigger candidate_interviews_ai_switches
  before insert or update of transcription_enabled, minutes_enabled on public.candidate_interviews
  for each row execute function public.candidate_interview_ai_switches();
