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

// Stage 2: deleting ONE workspace gives 30 days to restore it.
const stage2 = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261211130000_workspace_deletion_schedule.sql'), 'utf8');
const readFn = file => fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', file), 'utf8');

test('the database restores only with a free place and lists what the daily job must do', () => {
  assert.match(stage2, /function public\.workspace_deletion_restore[\s\S]*?pg_advisory_xact_lock\(pg_catalog\.hashtextextended\('workspace-limit:'/);
  assert.match(stage2, /return 'limit';/);
  assert.match(stage2, /revoke all on function public\.workspace_deletion_restore\(uuid, uuid\) from public, anon, authenticated;/);
  assert.match(stage2, /revoke all on function public\.workspace_deletions_due\(\) from public, anon, authenticated;/);
  assert.match(stage2, /s\.delete_after - interval '3 days' <= now\(\)/);
  assert.match(stage2, /perform public\.ai_interview_free_plan_cleanup\(new\.workspace_id\)/);
  assert.match(stage2, /select i\.id, 'cancel'[\s\S]*?i\.room_opened_at is null/);
  for (const name of ['culture_test_work_pending', 'behavior_test_work_pending', 'resume_match_work_pending']) assert.match(stage2, new RegExp(`function public\\.${name}[\\s\\S]*?workspace_is_frozen`), name);
});

test('scheduling charges extra AI usage first, stops the renewal, then freezes and tells owner and members', () => {
  const billing = readFn('billing/index.ts');
  const start = billing.indexOf('if (action === "scheduleWorkspaceDeletion")');
  const block = billing.slice(start, billing.indexOf('if (action === "restoreWorkspace")'));
  const settle = block.indexOf('ai_extra_needs_settling');
  const renewal = block.indexOf('cancel_at_period_end: true');
  const freeze = block.indexOf('from("workspace_deletion_schedules").insert');
  const mail = block.indexOf('"scheduled_owner"');
  assert.ok(settle > 0 && settle < renewal && renewal < freeze && freeze < mail);
  assert.match(block, /30 \* 86_400_000/);
  assert.match(block, /"scheduled_member"/);
  assert.match(block, /update\(\{ status: "revoked" \}\)/);
  assert.match(billing, /if \(schedule && action !== "restoreWorkspace" && action !== "listPaymentHistory"/, 'a frozen workspace refuses every other billing action');
  assert.match(billing, /rpc\("workspace_deletion_restore"/);
  assert.match(billing, /You already have 5 workspaces\. Delete one to restore this one\./);
});

test('the daily job sends the 3-day reminder and runs the final deletion with the shared cleanup', () => {
  const reconcile = readFn('billing-reconcile/index.ts');
  assert.match(reconcile, /rpc\("workspace_deletions_due"\)/);
  assert.match(reconcile, /"reminder_owner"/);
  assert.match(reconcile, /deleteWorkspaceNow\(\{ admin, stripe, projectUrl, serviceKey \}, item\.workspace_id, item\.owner_id\)/);
  assert.match(reconcile, /if \(item\.reason !== "workspace"\) continue;/, 'a workspace frozen with an account goes with the account (runAccountDeletions)');
});

test('workers and public pages respect a frozen workspace', () => {
  assert.match(readFn('interviews/index.ts'), /async function cancelForDeletion[\s\S]*?reason: "workspace_deletion"/);
  for (const file of ['culture-test/index.ts', 'behavior-test/index.ts', 'resume-match/index.ts']) assert.match(readFn(file), /frozenWorkspaces\(\)/, file);
  assert.match(readFn('applications/index.ts'), /rpc\("workspace_is_frozen"/);
  assert.match(readFn('team/index.ts'), /const canManage = frozen !== true/);
});

test('sent AI interviews of a frozen workspace are cancelled in Witcher even with the plan still active', () => {
  const worker = readFn('ai-interview-webhook/index.ts');
  const cancel = worker.slice(worker.indexOf('async function cancelForPlan'), worker.indexOf('async function syncAfterRace'));
  assert.match(cancel, /const frozen = await workspaceFrozen\(row\.workspace_id\);/);
  assert.match(cancel, /if \(!frozen && await premiumActive\(row\.workspace_id\)\)/);
  assert.match(cancel, /cancel_reason: frozen \? null : "plan"/);
  assert.match(worker, /rpc\("workspace_is_frozen"/);
});

test('the deletion e-mails exist in three languages', () => {
  const mail = readFn('billing/workspace-deletion-email.ts');
  assert.match(mail, /está agendado para exclusão/);
  assert.match(mail, /está programado para eliminarse/);
  assert.match(mail, /is scheduled for deletion/);
  assert.match(mail, /settingsUrl\.hash = "settings"/);
});
