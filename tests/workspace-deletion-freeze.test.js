const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Scheduled deletion, stage 1 (plano-exclusao-agendada.md): a workspace with a deletion schedule is frozen.
const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261211120000_workspace_deletion_freeze.sql'), 'utf8');

test('the deletion schedule table is closed to the browser', () => {
  assert.match(sql, /create table public\.workspace_deletion_schedules/);
  assert.match(sql, /alter table public\.workspace_deletion_schedules enable row level security;/);
  assert.match(sql, /revoke all on table public\.workspace_deletion_schedules from public, anon, authenticated;/);
  assert.match(sql, /grant all on table public\.workspace_deletion_schedules to service_role;/);
  assert.doesNotMatch(sql, /grant [a-z, ]+ on table public\.workspace_deletion_schedules to authenticated/);
});

test('a frozen workspace gives nobody access, the owner included', () => {
  const permission = sql.slice(sql.indexOf('function public.workspace_user_has_permission'), sql.indexOf('function public.current_user_can_manage_team'));
  const frozen = permission.indexOf('workspace_is_frozen(p_workspace_id) then false');
  const owner = permission.indexOf('w.owner_id = auth.uid()) then true');
  assert.ok(frozen > 0 && owner > frozen, 'the frozen check must come before the owner shortcut');
  assert.match(sql, /current_user_can_manage_team[\s\S]*?not public\.workspace_is_frozen\(p_workspace_id\)/);
  assert.match(sql, /workspace_user_has_active_subscription[\s\S]*?not public\.workspace_is_frozen\(p_workspace_id\)/);
});

test('public job pages of a frozen workspace are closed without changing the jobs', () => {
  assert.match(sql, /get_published_flow[\s\S]*?and not public\.workspace_is_frozen\(pf\.workspace_id\)/);
  assert.doesNotMatch(sql, /update public\.application_flows/);
});

test('the limit of 5 ignores workspaces scheduled for deletion', () => {
  for (const name of ['enforce_workspace_limit', 'current_user_can_create_workspace']) {
    const start = sql.indexOf(`function public.${name}`);
    const body = sql.slice(start, sql.indexOf('$function$;', start));
    assert.match(body, /not exists \(select 1 from public\.workspace_deletion_schedules s where s\.workspace_id = w\.id\)/, name);
  }
});

test('owner-only settings and the workspace row cannot change while frozen', () => {
  assert.match(sql, /rename_workspace[\s\S]*?perform public\.assert_workspace_not_frozen\(p_workspace_id\);/);
  assert.match(sql, /set_session_settings[\s\S]*?perform public\.assert_workspace_not_frozen\(p_workspace_id\);/);
  assert.match(sql, /set_ai_settings did not match the expected text/);
  assert.match(sql, /using \(owner_id = \(select auth\.uid\(\)\) and not public\.workspace_is_frozen\(id\)\)/);
  assert.match(sql, /revoke all on function public\.assert_workspace_not_frozen\(uuid\) from public, anon, authenticated;/);
});
