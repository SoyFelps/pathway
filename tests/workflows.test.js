// Workflows, phase 1 (plano-workflows.md): the database rules, the engine and the team permission. The behaviour itself was tested on staging.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const permission = read('supabase/migrations/20261221100000_workflows_permission.sql');
const sql = read('supabase/migrations/20261221110000_workflows.sql');
const edge = read('supabase/functions/team/index.ts');
const body = name => { const start = sql.indexOf(`create function public.${name}(`); assert.ok(start >= 0, name); return sql.slice(start, sql.indexOf('\n$$;', start)); };

test('the three tables are closed to the browser', () => {
  ['workflows', 'workflow_jobs', 'workflow_runs'].forEach(table => assert.ok(sql.includes(`alter table public.${table} enable row level security;`)));
  assert.ok(sql.includes('revoke all on public.workflows, public.workflow_jobs, public.workflow_runs from public, anon, authenticated;'));
  assert.ok(sql.includes('grant all on public.workflows, public.workflow_jobs, public.workflow_runs to service_role;'));
});

test('the browser may call only the page functions, never the engine', () => {
  const granted = sql.slice(sql.lastIndexOf('grant execute on function'));
  assert.ok(granted.includes('to authenticated, service_role;'));
  ['list_workflows', 'save_workflow', 'set_workflow_enabled', 'delete_workflow', 'get_workflow_options', 'get_workflow_runs', 'workflow_fails_candidate', 'get_candidate_workflow_moves']
    .forEach(name => assert.ok(granted.includes(`public.${name}(`), name));
  ['workflow_run_signal', 'workflow_match', 'workflow_conflicts', 'workflow_on_', 'workflow_uses_stage', 'workflow_stage_available', 'workflow_assert_access'].forEach(name => assert.ok(!granted.includes(name), name));
});

test('page functions need Workflows and Applicants; the consequences need Applicants only', () => {
  ['list_workflows', 'save_workflow', 'set_workflow_enabled', 'delete_workflow', 'get_workflow_options', 'get_workflow_runs'].forEach(name => assert.ok(body(name).includes('perform public.workflow_assert_access(p_workspace_id);'), name));
  assert.ok(body('workflow_assert_access').includes("'workflows') or not public.workspace_user_has_permission(p_workspace_id, 'applicants')"));
  ['workflow_fails_candidate', 'get_candidate_workflow_moves'].forEach(name => {
    assert.ok(body(name).includes("workspace_user_has_permission(v.workspace_id, 'applicants')"), name);
    assert.ok(!body(name).includes("'workflows'"), name);
  });
});

test('Failed is a destination only for a negative impression given by a person', () => {
  assert.ok(sql.includes("check (target_status <> 'failed' or (signal = 'human_impression' and signal_values = array['negative']))"));
  assert.ok(!/target_status in \([^)]*'(new|offer|hired|withdrawn)'/.test(sql), 'never New, Offer, Hired or Withdrawn');
});

test('the engine needs an active plan, locks the card and keeps the signal when a move fails', () => {
  const engine = body('workflow_run_signal');
  assert.ok(engine.includes('workspace_has_active_subscription') && engine.includes('workspace_is_frozen'));
  assert.ok(engine.includes('order by a.id for update'));
  assert.ok(engine.includes('v_latest.status <> v_origin then return'));
  assert.ok(engine.includes('exception when others then') && engine.includes("'failed', v_error"));
  assert.ok(sql.includes("on public.workflow_runs (workflow_id, flow_id, candidate_email) where state = 'moved'"), 'once per rule and candidate');
});

test('the team permission is off by default everywhere', () => {
  ['workspace_members', 'workspace_invitations'].forEach(table => assert.ok(permission.includes(`alter table public.${table} add column if not exists can_workflows boolean not null default false;`)));
  assert.ok(permission.includes('p_can_workflows boolean DEFAULT false'), 'invitations');
  assert.ok(permission.includes('p_can_workflows boolean DEFAULT NULL::boolean'), 'an older client leaves a member untouched');
  assert.ok(edge.includes('can_workflows: typeof permissions.workflows === "boolean" ? permissions.workflows : null'));
  assert.ok(edge.includes('p_can_workflows: permissions.can_workflows') && edge.includes('p_can_workflows: p.can_workflows'));
  assert.ok(edge.includes('...(p.can_workflows === null ? {} : { can_workflows: p.can_workflows })'));
  assert.equal((edge.match(/can_manage_companies,can_workflows,/g) || []).length, 3);
});

test('a column used by a rule that is on is protected, with a translated message', () => {
  const message = 'A workflow that is on uses this column. Change or turn off the workflow first.';
  assert.ok(sql.includes(message));
  ['pt-BR', 'es'].forEach(code => assert.ok(read(`locales/${code}.js`).includes(`'${message}'`), code));
});

// ---- the screens (phase 2) ----
const builder = read('builder.js');
const backend = read('backend.js');

test('the Workflows page needs both accesses, and the choice is off until somebody ticks it', () => {
  assert.ok(builder.includes("const canUseWorkflows = () => hasPermission('workflows') && hasPermission('applicants');"));
  assert.ok(builder.includes("${canUseWorkflows() ? `<button class=\"sidebar-link"));
  assert.ok(builder.includes("requestedPage === 'workflows') void renderWorkflows()"));
  assert.ok(builder.includes("permissions.can_workflows === true ? 'checked' : ''"));
  assert.ok(builder.includes('data-invite-permission="workflows"><span>'), 'the invitation box starts unticked');
  assert.ok(backend.includes('can_workflows: row.can_workflows'));
});

test('the browser only talks to the workflow functions, with the parameter names of the database', () => {
  assert.ok(!/from\('workflow/.test(backend), 'never the tables');
  ['list_workflows', 'get_workflow_options', 'save_workflow', 'set_workflow_enabled', 'delete_workflow', 'get_workflow_runs', 'workflow_fails_candidate', 'get_candidate_workflow_moves'].forEach(name => {
    const call = backend.match(new RegExp(`workflowRpc\\('${name}', \\{([\\s\\S]*?)\\}\\)`));
    assert.ok(call, name);
    const signature = sql.match(new RegExp(`create function public\\.${name}\\(([\\s\\S]*?)\\)\\s*\\n?\\s*returns`))[1];
    (call[1].match(/\bp_\w+(?=:)/g) || []).forEach(param => assert.ok(new RegExp(`\\b${param}\\b`).test(signature), name + ' has ' + param));
  });
});

test('the editor offers Failed only for a negative team impression and never New, Offer, Withdrawn or Hired', () => {
  assert.ok(builder.includes("const WF_NEVER = ['failed', 'new', 'offer', 'withdrawn', 'hired'];"));
  assert.ok(builder.includes("if (signal === 'human_impression' && values.length === 1 && values[0] === 'negative') list.push("));
});

test('people without the Workflows access still see what the rules do', () => {
  assert.ok(builder.includes('B.workflowFailsCandidate(row.id)'), 'notice in the Finalize interview window');
  assert.equal((builder.match(/getCandidateWorkflowMoves\(group\.latest\.id\)/g) || []).length, 2, 'history and export');
});

test('the open board reloads when the person returns to the tab, but not over a drag, a window, a selection or a save', () => {
  assert.ok(builder.includes("document.addEventListener('visibilitychange', () => { void refreshOpenBoard(); });"));
  assert.ok(builder.includes("const boardIsBusy = () => Boolean(boardSaves || selectMode || modalRoot.innerHTML || root.querySelector('.applicant-card.dragging'));"));
  assert.ok(builder.includes('boardSaveCount !== asked.saves'), 'a move saved meanwhile makes the answer old');
});
