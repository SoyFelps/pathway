-- Scheduled deletion, stage 2 (plano-exclusao-agendada.md, sections 4, 6, 7 and 12): deleting ONE workspace gives 30 days to restore it.
-- Stage 1 (workspace_deletion_freeze) froze a workspace that has a row in workspace_deletion_schedules. This migration adds what the screens,
-- the billing function and the daily job need. The schedule itself is still written only by the edge functions (service role).

-- 1) The list of workspaces says when a workspace will be deleted (null = not scheduled). The owner's scheduled workspaces stay in the list
--    (the Settings page shows them under "Deleted workspaces"); a member sees theirs with the "scheduled for deletion" screen.
drop function if exists public.list_my_workspaces();
create function public.list_my_workspaces()
returns table(workspace_id uuid, name text, created_at timestamp with time zone, is_owner boolean, is_last boolean, premium_active boolean,
              can_flows boolean, can_applicants boolean, can_manage_team boolean, can_customize_stages boolean, can_view_reports boolean,
              can_diversity boolean, plan text, can_manage_companies boolean, deletion_at timestamp with time zone)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if auth.uid() is null then raise exception 'Sign in to see your workspaces.' using errcode = '42501'; end if;
  return query
    select w.id, w.name, w.created_at, true, coalesce(p.last_workspace_id = w.id, false), public.workspace_has_active_subscription(w.id),
           true, true, true, true, true, true, public.workspace_plan(w.id), true, s.delete_after
    from public.workspaces w
    left join public.profiles p on p.user_id = auth.uid()
    left join public.workspace_deletion_schedules s on s.workspace_id = w.id
    where w.owner_id = auth.uid()
    union all
    select w.id, w.name, w.created_at, false, coalesce(p.last_workspace_id = w.id, false), public.workspace_has_active_subscription(w.id),
           m.can_flows, m.can_applicants, m.can_manage_team, m.can_customize_stages, m.can_view_reports, m.can_diversity, public.workspace_plan(w.id),
           m.can_manage_companies, s.delete_after
    from public.workspace_members m
    join public.workspaces w on w.id = m.workspace_id
    left join public.profiles p on p.user_id = auth.uid()
    left join public.workspace_deletion_schedules s on s.workspace_id = w.id
    where m.user_id = auth.uid()
    order by 3, 1;
end;
$function$;
revoke all on function public.list_my_workspaces() from public, anon;
grant execute on function public.list_my_workspaces() to authenticated, service_role;

-- 2) Restore: only with a free place among the 5 owned workspaces (like GitHub: a deleted workspace frees its place at once, so restoring needs one).
--    Same lock as enforce_workspace_limit, so a restore and a new workspace can never both take the last place.
create or replace function public.workspace_deletion_restore(p_workspace_id uuid, p_owner_id uuid)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  c_max constant integer := 5;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('workspace-limit:' || p_owner_id::text, 0));
  if not exists (select 1 from public.workspace_deletion_schedules s
                  join public.workspaces w on w.id = s.workspace_id
                 where s.workspace_id = p_workspace_id and w.owner_id = p_owner_id and s.reason = 'workspace') then
    return 'not_found';
  end if;
  if (select count(*) from public.workspaces w
       where w.owner_id = p_owner_id
         and not exists (select 1 from public.workspace_deletion_schedules s where s.workspace_id = w.id)) >= c_max then
    return 'limit';
  end if;
  delete from public.workspace_deletion_schedules where workspace_id = p_workspace_id;
  return 'restored';
end;
$function$;
revoke all on function public.workspace_deletion_restore(uuid, uuid) from public, anon, authenticated;
grant execute on function public.workspace_deletion_restore(uuid, uuid) to service_role;

-- 3) What the daily job (billing-reconcile) has to do: the reminder 3 days before, and the final deletion once the date has come.
create or replace function public.workspace_deletions_due()
returns table(workspace_id uuid, owner_id uuid, reason text, delete_after timestamptz, kind text)
language sql
stable
security definer
set search_path to ''
as $function$
  select s.workspace_id, s.owner_id, s.reason, s.delete_after, 'final'
    from public.workspace_deletion_schedules s
   where s.delete_after <= now()
  union all
  select s.workspace_id, s.owner_id, s.reason, s.delete_after, 'reminder'
    from public.workspace_deletion_schedules s
   where s.reminder_sent_at is null
     and s.delete_after > now()
     and s.delete_after - interval '3 days' <= now()
  order by 4;
$function$;
revoke all on function public.workspace_deletions_due() from public, anon, authenticated;
grant execute on function public.workspace_deletions_due() to service_role;

-- 4) Freezing cancels what cannot wait 30 days: AI interviews not started (the same cleanup as when a plan ends: waiting ones are deleted, sent ones
--    are cancelled in Witcher by the worker; one in progress finishes). Human interviews are cancelled by the interviews worker (it e-mails the candidate).
create or replace function public.workspace_deletion_on_schedule()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.ai_interview_free_plan_cleanup(new.workspace_id);
  return null;
end;
$function$;
revoke all on function public.workspace_deletion_on_schedule() from public, anon, authenticated;
create trigger workspace_deletion_schedules_freeze after insert on public.workspace_deletion_schedules
  for each row execute function public.workspace_deletion_on_schedule();

-- 5) Human interviews: no reminders in a frozen workspace, and every open interview is handed to the worker to be cancelled ('cancel' items:
--    the worker cancels it and e-mails the candidate). An interview whose meeting room was already opened is left alone.
create or replace function public.candidate_interview_reminders_due()
returns table(interview_id uuid, reminder text)
language sql
stable
security definer
set search_path to ''
as $function$
  select i.id, '24h'
    from public.candidate_interviews i
   where i.state = 'confirmed' and i.reminder_24h_sent_at is null and i.invited_at is not null
     and i.starts_at - interval '24 hours' <= now() and i.starts_at - interval '2 hours' > now()
     and i.invited_at <= i.starts_at - interval '24 hours'
     and public.workspace_has_active_subscription(i.workspace_id)
     and not public.workspace_is_frozen(i.workspace_id)
  union all
  select i.id, '2h'
    from public.candidate_interviews i
   where i.state = 'confirmed' and i.reminder_2h_sent_at is null and i.invited_at is not null
     and i.starts_at - interval '2 hours' <= now() and i.starts_at - interval '10 minutes' > now()
     and i.invited_at <= i.starts_at - interval '2 hours'
     and public.workspace_has_active_subscription(i.workspace_id)
     and not public.workspace_is_frozen(i.workspace_id)
  union all
  select i.id, '10m'
    from public.candidate_interviews i
   where i.state = 'confirmed' and i.reminder_10m_sent_at is null and i.invited_at is not null
     and i.starts_at - interval '10 minutes' <= now() and i.starts_at > now()
     and i.invited_at <= i.starts_at - interval '10 minutes'
     and public.workspace_has_active_subscription(i.workspace_id)
     and not public.workspace_is_frozen(i.workspace_id)
  union all
  select i.id, 'cancel'
    from public.candidate_interviews i
    join public.workspace_deletion_schedules s on s.workspace_id = i.workspace_id
   where i.state in ('awaiting_schedule', 'invited', 'confirmed', 'declined', 'reschedule_requested')
     and i.room_opened_at is null;
$function$;

-- 6) Tests and resume analysis: nothing new goes out from a frozen workspace (no invitation, no reminder, no analysis). Tests already sent can
--    still be answered. Whatever is waiting simply waits: after a restore it goes out as usual.
create or replace function public.culture_test_work_pending()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (select 1 from public.culture_tests t
                  where t.state = 'pending' and t.next_at <= now() and (t.lease_until is null or t.lease_until < now())
                    and not public.workspace_is_frozen(t.workspace_id))
      or exists (select 1 from public.culture_tests t
                  where t.state = 'invited' and t.reminder_at is null and t.invited_at <= now() - interval '3 days' and t.expires_at > now()
                    and not public.workspace_is_frozen(t.workspace_id))
      or exists (select 1 from public.culture_raters r
                  where r.state = 'invited' and r.reminder_at is null and r.invited_at <= now() - interval '7 days' and r.expires_at > now()
                    and not public.workspace_is_frozen(r.workspace_id))
$function$;

create or replace function public.behavior_test_work_pending()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (select 1 from public.behavior_tests t
                  where t.state = 'pending' and t.next_at <= now() and (t.lease_until is null or t.lease_until < now())
                    and not public.workspace_is_frozen(t.workspace_id))
      or exists (select 1 from public.behavior_tests t
                  where t.state = 'invited' and t.reminder_at is null and t.invited_at <= now() - interval '3 days' and t.expires_at > now()
                    and not public.workspace_is_frozen(t.workspace_id))
$function$;

create or replace function public.resume_match_work_pending()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (select 1 from public.resume_matches m
                  where m.state = 'pending' and m.next_at <= now() and (m.lease_until is null or m.lease_until < now())
                    and not public.workspace_is_frozen(m.workspace_id))
$function$;
