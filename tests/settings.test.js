const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Settings opens from the user menu in the header (not from the sidebar) and shows the e-mail read-only with shared sign-out', () => {
  const builder = read('builder.js');
  assert.match(builder, /data-user-menu="settings"/);
  assert.match(builder, /function renderSettings\(\)/);
  const sidebar = builder.slice(builder.indexOf('function renderSidebar(active)'), builder.indexOf('function bindSidebar()'));
  const withWorkspace = sidebar.slice(sidebar.indexOf('\n    return `<aside class="app-sidebar" aria-label="Workspace navigation"'));
  assert.doesNotMatch(withWorkspace, /data-route="settings"/, 'with a workspace, Settings is only in the user menu');
  assert.match(sidebar, /if \(!workspace \|\| frozenAt\) return `<aside[\s\S]*data-route="settings"/, 'without a workspace (or in one scheduled for deletion) the sidebar offers only Settings');
  assert.match(builder, /Email address/);
  assert.match(builder, /<h2 id="settings-account-heading">\$\{t\('Sign-in and security'\)\}<\/h2>/);
  assert.match(builder, /id="settings-signout"[\s\S]*?doSignOut/);
  assert.match(builder, /else if \(requestedPage === 'settings'\) renderSettings\(\)/);
});

test('Settings exposes leave only to members, workspace deletion only to owners, and password-confirmed account deletion', () => {
  const builder = read('builder.js');
  // One row per workspace: owners get Rename and Delete, members get Leave.
  assert.match(builder, /item\.isOwner\s*\? `<button[^`]*data-ws-rename[^`]*data-ws-delete[^`]*`\s*: `<button[^`]*data-ws-leave/);
  assert.match(builder, /id="settings-delete-account"/);
  assert.match(builder, /showAccountDeletionConfirmation/);
  assert.doesNotMatch(builder, /Delete account · Coming soon/);
  assert.match(builder, /showLeaveTeamConfirmation/);
  assert.match(builder, /immediately lose access to this workspace and its data/);
});

test('owner must type the exact workspace name and sees the 30 days to restore, the cancelled interviews and the no-refund rule', () => {
  const builder = read('builder.js');
  const start = builder.indexOf('function showDeleteWorkspaceConfirmation(item = workspace)');
  const end = builder.indexOf('function formatInvoiceAmount(', start);
  const modal = builder.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(modal, /For 30 days you can restore it from Settings/);
  assert.match(modal, /scheduled interviews are cancelled/);
  assert.match(modal, /not refunded/);
  assert.match(modal, /input\.value\.trim\(\) !== name/);
  assert.match(modal, /await window\.PathwayBackend\.scheduleWorkspaceDeletion\(item\.id\)/);
  assert.doesNotMatch(modal, /PathwayBackend\.deleteWorkspace\(/);
});

test('workspace deletion names the workspace (the server still checks the person owns it) and requires an authenticated session', () => {
  const backend = read('backend.js');
  assert.match(backend, /async function deleteWorkspace\(workspaceId = ''\)/);
  assert.match(backend, /const session = await requireSession\(\)/);
  assert.match(backend, /JSON\.stringify\(\{ action: 'deleteWorkspace', workspaceId: workspaceId \|\| currentWorkspaceId \}\)/);
  assert.match(backend, /if \(!payload\.deleted\)/);
  assert.match(backend, /deleteWorkspace,/);
});

test('server deletion is owner-verified, cancels immediately, revokes access, cleans storage, then deletes the workspace', () => {
  const billing = read('supabase/functions/billing/index.ts');
  assert.match(billing, /from\("workspaces"\)\.select\("id,name"\)\.eq\("owner_id", auth\.user\.id\)/);
  assert.match(billing, /action !== "deleteWorkspace"/);
  assert.match(billing, /deleteWorkspaceNow\(\{ admin, stripe, projectUrl, serviceKey \}, workspace\.id, auth\.user\.id\)/);
  // the cleanup itself lives in workspace-cleanup.ts, shared with the daily job (billing-reconcile) that runs the scheduled deletions
  const edge = read('supabase/functions/billing/workspace-cleanup.ts');
  const start = edge.indexOf('export async function deleteWorkspaceNow');
  const deletion = edge.slice(start);
  const end = edge.length;
  assert.ok(start >= 0 && end > start);
  const unpublish = deletion.indexOf('from("application_flows")');
  const cancel = deletion.indexOf('stripe.subscriptions.cancel(existing.stripe_subscription_id, { invoice_now: false, prorate: false })');
  const invitations = deletion.indexOf('from("workspace_invitations").delete()');
  const members = deletion.indexOf('from("workspace_members").delete()');
  const storage = deletion.indexOf('removeResumeFiles(admin, workspaceId)');
  const workspaceDelete = deletion.indexOf('from("workspaces").delete()');
  assert.ok(unpublish >= 0 && unpublish < cancel);
  assert.ok(cancel < invitations && invitations < members && members < storage && storage < workspaceDelete);
  assert.match(edge, /status: "canceled", current_period_end: new Date\(\)\.toISOString\(\), cancel_at_period_end: false/);
  assert.match(edge, /admin\.storage\.from\(RESUME_BUCKET\)\.list/);
  assert.equal(edge, read('supabase/functions/billing-reconcile/workspace-cleanup.ts'), 'the two workspace-cleanup.ts copies must stay identical');
  assert.equal(read('supabase/functions/billing/workspace-deletion-email.ts'), read('supabase/functions/billing-reconcile/workspace-deletion-email.ts'), 'the two workspace-deletion-email.ts copies must stay identical');
  assert.match(edge, /admin\.storage\.from\(RESUME_BUCKET\)\.remove/);
  assert.doesNotMatch(deletion, /auth\.admin\.deleteUser/);
});

test('late signed Stripe events cannot recreate a deleted workspace subscription and cancel any live orphan subscription', () => {
  const webhook = read('supabase/functions/billing-webhook/index.ts');
  assert.match(webhook, /async function cancelSubscriptionForDeletedWorkspace/);
  assert.match(webhook, /stripe\.subscriptions\.cancel\(subscriptionId, \{ invoice_now: false, prorate: false \}\)/);
  assert.match(webhook, /from\("workspaces"\)[\s\S]*?if \(!workspace\)[\s\S]*?cancelSubscriptionForDeletedWorkspace\(subscription\.id\)/);
});

test('Settings uses a fresh cache version for frontend assets', () => {
  const html = read('index.html');
  assert.match(html, /styles\.css\?v=mw3-20261211d/);
  assert.match(html, /backend\.js\?v=mw3-20261211d/);
  assert.match(html, /auth\.js\?v=mw3-20261211d/);
  assert.match(html, /builder\.js\?v=mw3-20261211d/);
});

test('Sign-in and security: shows whether a password is set and Google is connected, and opens change or create password', () => {
  const builder = read('builder.js'), auth = read('auth.js'), backend = read('backend.js');
  assert.ok(builder.includes('window.PathwayBackend.getMySignInMethods()'));
  assert.ok(builder.includes("methods.hasPassword ? t('Change password') : t('Create a password')"));
  assert.ok(builder.includes('window.PathwayAuth.showPasswordDialog({ hasPassword: methods.hasPassword, email: user.email'));
  assert.ok(backend.includes("client.rpc('my_sign_in_methods')"));
  // change: the current password is checked by signing in again with the CAPTCHA token, then the other devices are signed out (D5)
  const change = backend.slice(backend.indexOf('async function changePassword'), backend.indexOf('async function sendPasswordCode'));
  assert.ok(change.indexOf('signInWithPassword') > 0 && change.indexOf('signInWithPassword') < change.indexOf('updateUser({ password: newPassword })'));
  assert.ok(change.includes("signOut({ scope: 'others' })"));
  // create (no password yet, Google account): a 6-digit code from Supabase reauthentication, sent as the nonce (D4)
  assert.ok(backend.includes('client.auth.reauthenticate()'));
  assert.ok(backend.includes('updateUser({ password: newPassword, nonce })'));
  assert.ok(auth.includes("if (next !== confirmValue) { showError(t('The two new passwords do not match.')); return; }"));
  assert.ok(auth.includes('autocomplete="one-time-code"') && auth.includes('autocomplete="new-password"'));
  assert.ok(auth.includes("requestToken(modalRoot.querySelector('#password-captcha'))"));
});

test('the sign-in methods function tells only two yes/no values about the signed-in account', () => {
  const sql = read('supabase/migrations/20261210100000_sign_in_methods.sql');
  assert.ok(sql.includes('returns table (has_password boolean, has_google boolean)'));
  assert.ok(sql.includes('where u.id = auth.uid()'));
  assert.match(sql, /revoke all on function public\.my_sign_in_methods\(\) from public, anon, authenticated;\s+grant execute on function public\.my_sign_in_methods\(\) to authenticated;/);
  // a Google account gets the name from Google and no automatic workspace (D3); e-mail sign-up is unchanged
  assert.ok(sql.includes("nullif(btrim(meta ->> 'given_name'), '')") && sql.includes("nullif(btrim(meta ->> 'family_name'), '')"));
  assert.match(sql, /if coalesce\(new\.raw_app_meta_data ->> 'provider', 'email'\) <> 'email' then\s+return new;/);
  assert.ok(sql.includes('insert into public.workspaces (owner_id, name) values (new.id, workspace_name);'));
});
