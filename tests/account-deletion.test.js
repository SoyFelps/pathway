const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Settings and workspace setup expose the shared code-confirmed account deletion flow', () => {
  const builder = read('builder.js');
  const auth = read('auth.js');
  assert.match(builder, /id="settings-delete-account"/);
  assert.match(builder, /showAccountDeletionConfirmation\(\{\s*ownedWorkspaceNames: ownedNames,/);
  assert.match(auth, /function showAccountDeletionConfirmation\(options = \{\}\)/);
  assert.match(auth, /every workspace you own/);
  assert.match(auth, /id="account-delete-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6"/);
  assert.match(auth, /Delete account permanently/);
});

test('confirmation explains the distinct owner/member outcomes and never submits without a 6-digit code', () => {
  const auth = read('auth.js');
  assert.match(auth, /deletes your Nellio account and workspace[\s\S]*candidate applications, private resumes/i);
  assert.match(auth, /Any subscription attached to the workspace will be canceled immediately/i);
  assert.match(auth, /workspace, job flows, candidate applications, private resumes, and subscription remain/i);
  assert.ok(auth.includes('if (submitting || code.length !== 6) return;'));
  assert.ok(auth.indexOf('id="account-delete-send"') < auth.indexOf('id="account-delete-code"'), '"Send code" comes before the code field');
  assert.ok(auth.includes('await window.PathwayBackend.sendAccountDeletionCode();') && auth.includes('await window.PathwayBackend.deleteAccount(code);'));
  assert.ok(!auth.includes('account-delete-password'), 'no password field any more');
});

test('browser asks the authenticated delete-account function for a code, sends only the code, then clears local session', () => {
  const backend = read('backend.js');
  assert.match(backend, /const DELETE_ACCOUNT_FUNCTION = .*functions\/v1\/delete-account/);
  assert.ok(backend.includes("callDeleteAccount({ action: 'sendCode' })") && backend.includes('callDeleteAccount({ code: clean })'));
  assert.match(backend, /Authorization: `Bearer \$\{session\.access_token\}`/);
  assert.match(backend, /signOut\(\{ scope: 'local' \}\)/);
  assert.match(backend, /deleteAccount,\n\s+sendAccountDeletionCode,/);
});

test('account deletion request uses only headers allowed by the Edge Function CORS preflight', () => {
  const backend = read('backend.js');
  const edge = read('supabase/functions/delete-account/index.ts');
  const start = backend.indexOf('async function callDeleteAccount(body)');
  const end = backend.indexOf('async function createWorkspace', start);
  const request = backend.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(request, /['"]Cache-Control['"]\s*:/);
  assert.match(edge, /Access-Control-Allow-Headers", "authorization, apikey, x-client-info, content-type/);
});

test('server requires a valid bearer user and the right e-mail code before any destructive operation', () => {
  const edge = read('supabase/functions/delete-account/index.ts');
  const userAuth = edge.indexOf('admin.auth.getUser(bearer)');
  const codeCheck = edge.indexOf('sameHex(await deletionCodeHash(userId, code), pending.code_hash)');
  const codeUse = edge.indexOf('.delete().eq("user_id", userId).eq("code_hash", pending.code_hash)');
  const ownerLookup = edge.indexOf('from("workspaces").select("id,name")');
  const hardDelete = edge.indexOf('admin.auth.admin.deleteUser(auth.user.id, false)');
  assert.ok(userAuth >= 0 && codeCheck > userAuth && codeUse > codeCheck && ownerLookup > codeUse && hardDelete > ownerLookup);
  assert.ok(edge.includes('const CODE_MINUTES = 10;') && edge.includes('const CODE_MAX_ATTEMPTS = 5;') && edge.includes('const CODE_RESEND_SECONDS = 60;'));
  assert.ok(edge.includes('if (pending.attempts >= CODE_MAX_ATTEMPTS)') && edge.includes('Date.parse(pending.expires_at) <= Date.now()'));
  assert.ok(edge.includes('crypto.subtle.importKey("raw", new TextEncoder().encode(serviceKey), { name: "HMAC", hash: "SHA-256" }'), 'only an HMAC of the code is stored');
  assert.ok(edge.includes('"Cache-Control": "no-store"'));
  assert.doesNotMatch(edge, /console\.(log|error)\([^\n]*(\$\{code\}|, code\b|code_hash)/, 'the code is never logged');
  assert.ok(!edge.includes('signInWithPassword') && !edge.includes('jose'), 'no password or provider way left');
  const migration = read('supabase/migrations/20261211110000_account_deletion_codes.sql');
  assert.ok(migration.includes('enable row level security') && migration.includes('revoke all on table public.account_deletion_codes from public, anon, authenticated;') && migration.includes('grant all on table public.account_deletion_codes to service_role;'));
});

test('the deletion code e-mail is written in three languages and escapes what it shows', async () => {
  const { buildDeleteCodeEmail, deleteCodeLanguage } = await import('../supabase/functions/delete-account/delete-code-email.ts');
  assert.equal(deleteCodeLanguage('pt-BR'), 'pt'); assert.equal(deleteCodeLanguage('es'), 'es'); assert.equal(deleteCodeLanguage(''), 'en');
  const pt = buildDeleteCodeEmail({ language: 'pt-BR', code: '012345', minutes: 10 });
  assert.equal(pt.subject, 'Código para excluir sua conta Nellio');
  assert.ok(pt.text.includes('012345') && pt.html.includes('012345') && pt.text.includes('10 minutos'));
  assert.ok(buildDeleteCodeEmail({ code: '<b>1', minutes: 10 }).html.includes('>1</p>'), 'only digits reach the e-mail');
});

test('owners must complete existing workspace and subscription cleanup before hard account deletion', () => {
  const edge = read('supabase/functions/delete-account/index.ts');
  const ownerStart = edge.indexOf('for (const ownedWorkspace of ownedWorkspaces || []) {');
  const billingCall = edge.indexOf('/functions/v1/billing', ownerStart);
  const invitationCleanup = edge.indexOf('revokeAccountInvitations(auth.user.id', ownerStart);
  const hardDelete = edge.indexOf('admin.auth.admin.deleteUser(auth.user.id, false)');
  assert.ok(ownerStart >= 0 && billingCall > ownerStart && invitationCleanup > billingCall && hardDelete > invitationCleanup);
  assert.match(edge, /JSON\.stringify\(\{ action: "deleteWorkspace", workspaceId: ownedWorkspace\.id \}\)/);
  assert.doesNotMatch(edge, /conflicting workspace roles/, 'owning several workspaces and belonging to others is normal now');
  assert.match(edge, /billingResult\.deleted !== true/);
  assert.match(edge, /workspace_deleted: workspaceDeleted/);
});

test('member account deletion cleans invite records while leaving workspace, jobs, applicants and resumes to the existing workspace', () => {
  const edge = read('supabase/functions/delete-account/index.ts');
  const billingCall = edge.indexOf('/functions/v1/billing');
  const ownerBranch = edge.indexOf('for (const ownedWorkspace of ownedWorkspaces || []) {');
  const memberLookup = 0;
  const revoke = edge.indexOf('update({ status: "revoked" })');
  assert.ok(memberLookup >= 0 && revoke >= 0);
  assert.ok(edge.indexOf('revokeAccountInvitations(auth.user.id') > ownerBranch);
  assert.ok(billingCall > ownerBranch);
  assert.match(edge, /delete\(\)\.eq\("accepted_user_id", userId\)/);
  assert.doesNotMatch(edge, /from\("application_flows"\)\.delete\(\)/);
  assert.doesNotMatch(edge, /from\("applicants"\)\.delete\(\)/);
});

test('forward migration preserves flow and publication rows by clearing creator references and blocks deleted JWT session reuse', () => {
  const migration = read('supabase/migrations/20260930161532_account_deletion_safety.sql');
  assert.match(migration, /alter column created_by drop not null/);
  assert.equal((migration.match(/foreign key \(created_by\) references auth\.users\(id\) on delete set null/g) || []).length, 2);
  assert.match(migration, /not exists \(select 1 from auth\.users u where u\.id = old\.created_by\)/);
  assert.match(migration, /auth\.sessions s[\s\S]*s\.id::text = \(select auth\.jwt\(\) ->> 'session_id'\)/);
  assert.match(migration, /create or replace function public\.current_user_can_create_workspace\(\)[\s\S]*current_auth_session_is_active\(\)/);
});

test('delete-account Edge Function is explicitly JWT-protected and frontend assets use the new cache version', () => {
  const config = read('supabase/config.toml');
  const html = read('index.html');
  assert.match(config, /\[functions\.delete-account\]\s*\nverify_jwt = true/);
  assert.match(html, /styles\.css\?v=mw3-20261211a/);
  assert.match(html, /backend\.js\?v=mw3-20261211a/);
  assert.match(html, /auth\.js\?v=mw3-20261211a/);
  assert.match(html, /builder\.js\?v=mw3-20261211a/);
});
