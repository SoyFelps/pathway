-- Workflows, phase 1 (plano-workflows.md, section 6): the team permission "Workflows" (can_workflows), OFF by default like Diversity.
-- The owner always has it. The functions below keep their live definition and only gain the new flag, so each one is patched in place:
-- wf_patch stops the migration if the text it expects is not there exactly the expected number of times.
-- Rollback: put the definitions of 20261211130000_workspace_deletion_schedule.sql / 20261204160000_companies_permission.sql back and drop the two columns.

alter table public.workspace_members add column if not exists can_workflows boolean not null default false;
alter table public.workspace_invitations add column if not exists can_workflows boolean not null default false;

create function pg_temp.wf_patch(p_text text, p_find text, p_put text, p_times integer default 1) returns text language plpgsql as $$
begin
  if (length(p_text) - length(replace(p_text, p_find, ''))) / length(p_find) <> p_times then
    raise exception 'workflows migration: expected % time(s): %', p_times, p_find;
  end if;
  return replace(p_text, p_find, p_put);
end;
$$;

do $migration$
declare
  d text;
begin
  d := pg_get_functiondef('public.workspace_user_has_permission(uuid, text)'::regprocedure);
  execute pg_temp.wf_patch(d, 'when ''diversity'' then m.can_diversity', 'when ''diversity'' then m.can_diversity when ''workflows'' then m.can_workflows');

  d := pg_get_functiondef('public.accept_team_invitation(text)'::regprocedure);
  d := pg_temp.wf_patch(d, 'can_diversity, can_manage_companies, invited_by)', 'can_diversity, can_manage_companies, can_workflows, invited_by)');
  execute pg_temp.wf_patch(d, 'invitation.can_manage_companies, invitation.invited_by', 'invitation.can_manage_companies, invitation.can_workflows, invitation.invited_by');

  d := pg_get_functiondef('public.export_my_data()'::regprocedure);
  execute pg_temp.wf_patch(d, '''canDiversity'', m.can_diversity,', '''canDiversity'', m.can_diversity, ''canWorkflows'', m.can_workflows,', 2);

  d := pg_get_functiondef('public.create_team_invitation(uuid, text, text, text, boolean, boolean, boolean, boolean, boolean, boolean, boolean)'::regprocedure);
  d := pg_temp.wf_patch(d, 'p_can_manage_companies boolean DEFAULT true)', 'p_can_manage_companies boolean DEFAULT true, p_can_workflows boolean DEFAULT false)');
  d := pg_temp.wf_patch(d, 'can_diversity, can_manage_companies, invited_by', 'can_diversity, can_manage_companies, can_workflows, invited_by');
  d := pg_temp.wf_patch(d, 'coalesce(p_can_manage_companies, true), actor', 'coalesce(p_can_manage_companies, true), coalesce(p_can_workflows, false), actor');
  drop function public.create_team_invitation(uuid, text, text, text, boolean, boolean, boolean, boolean, boolean, boolean, boolean);
  execute d;

  d := pg_get_functiondef('public.update_team_member_permissions(uuid, uuid, boolean, boolean, boolean, boolean, boolean, boolean, boolean)'::regprocedure);
  d := pg_temp.wf_patch(d, 'p_can_manage_companies boolean DEFAULT NULL::boolean)', 'p_can_manage_companies boolean DEFAULT NULL::boolean, p_can_workflows boolean DEFAULT NULL::boolean)');
  d := pg_temp.wf_patch(d, 'can_manage_companies = coalesce(p_can_manage_companies, can_manage_companies)', 'can_manage_companies = coalesce(p_can_manage_companies, can_manage_companies),
    can_workflows = coalesce(p_can_workflows, can_workflows)');
  drop function public.update_team_member_permissions(uuid, uuid, boolean, boolean, boolean, boolean, boolean, boolean, boolean);
  execute d;

  d := pg_get_functiondef('public.list_my_workspaces()'::regprocedure);
  d := pg_temp.wf_patch(d, 'deletion_at timestamp with time zone)', 'deletion_at timestamp with time zone, can_workflows boolean)');
  d := pg_temp.wf_patch(d, 'true, s.delete_after', 'true, s.delete_after, true');
  d := pg_temp.wf_patch(d, 'm.can_manage_companies, s.delete_after', 'm.can_manage_companies, s.delete_after, m.can_workflows');
  drop function public.list_my_workspaces();
  execute d;

  d := pg_get_functiondef('public.list_team_overview(uuid)'::regprocedure);
  d := pg_temp.wf_patch(d, 'can_manage_companies boolean)', 'can_manage_companies boolean, can_workflows boolean)');
  d := pg_temp.wf_patch(d, '''name''), true, true, true, true', '''name''), true, true, true, true, true');
  d := pg_temp.wf_patch(d, 'm.can_diversity, m.can_manage_companies', 'm.can_diversity, m.can_manage_companies, m.can_workflows');
  drop function public.list_team_overview(uuid);
  execute d;
end;
$migration$;

revoke all on function public.create_team_invitation(uuid, text, text, text, boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.create_team_invitation(uuid, text, text, text, boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean) to authenticated, service_role;
revoke all on function public.update_team_member_permissions(uuid, uuid, boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.update_team_member_permissions(uuid, uuid, boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean) to authenticated, service_role;
revoke all on function public.list_my_workspaces() from public, anon;
grant execute on function public.list_my_workspaces() to authenticated, service_role;
revoke all on function public.list_team_overview(uuid) from public, anon;
grant execute on function public.list_team_overview(uuid) to authenticated, service_role;
drop function pg_temp.wf_patch(text, text, text, integer);
