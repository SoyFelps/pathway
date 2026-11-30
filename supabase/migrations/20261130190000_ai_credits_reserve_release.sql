-- AI credits, reserve: a human interview stops reserving credits as soon as its transcript is over (owner decision, 2026-11-30).
-- Before, the reserve of a meeting with transcription/minutes lasted until the interview was finalized, cancelled, or 2 hours after its start, so for a
-- while the cost already written to the ledger and the reserve counted twice. Now the reserve also ends when the transcript of that interview is in a final
-- state ('done': transcript and minutes written; 'failed': nothing more will be spent). If people come back to the room the transcript goes back to
-- 'recording' and the reserve counts again (inside the 2 hours). Nothing else changes: AI interviews, the estimates and ai_credit_status are the same.
-- To undo: restore ai_reserved_nano_usd from 20261130180000_ai_credits_reserve.sql.

create or replace function public.ai_reserved_nano_usd(p_workspace_id uuid)
returns bigint
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((select count(*) from public.ai_interviews i where i.workspace_id = p_workspace_id and i.state in ('invited', 'in_progress')), 0)
           * coalesce(public.ai_reserve_estimate_nano_usd('interview'), 0)
       + coalesce((select count(*) from public.candidate_interviews c
                    where c.workspace_id = p_workspace_id
                      and c.state in ('invited', 'confirmed', 'reschedule_requested')
                      and (c.transcription_enabled is true or c.minutes_enabled is true)
                      and c.starts_at is not null and c.starts_at + interval '2 hours' > now()
                      and not exists (select 1 from public.meeting_transcripts t where t.interview_id = c.id and t.state in ('done', 'failed'))), 0)
           * coalesce(public.ai_reserve_estimate_nano_usd('meeting'), 0)
$function$;
revoke all on function public.ai_reserved_nano_usd(uuid) from public, anon, authenticated;
grant execute on function public.ai_reserved_nano_usd(uuid) to service_role;
