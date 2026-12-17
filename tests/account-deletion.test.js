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
  assert.match(builder, /30 days after the request/);
});

test('confirmation explains the 30 days, the freeze and the restore link, and never submits without a 6-digit code', () => {
  const auth = read('auth.js');
  assert.match(auth, /will be permanently deleted in 30 days/);
  assert.match(auth, /their subscriptions stop renewing/);
  assert.match(auth, /restore everything with the link we send by e-mail/);
  assert.match(auth, /Before deleting, download your data in Settings\./);
  assert.ok(auth.includes('if (submitting || code.length !== 6) return;'));
  assert.ok(auth.indexOf('id="account-delete-send"') < auth.indexOf('id="account-delete-code"'), '"Send code" comes before the code field');
  assert.ok(auth.includes('await window.PathwayBackend.sendAccountDeletionCode();') && auth.includes('await window.PathwayBackend.deleteAccount(code);'));
  assert.ok(auth.includes('finishScheduled(result.deletionAt)'), 'the sign-in screen tells the date and the e-mail');
  assert.ok(!auth.includes('Delete account permanently') && !auth.includes('account-delete-password'));
});

test('browser asks the authenticated delete-account function for a code, sends only the code, then clears local session', () => {
  const backend = read('backend.js');
  assert.match(backend, /const DELETE_ACCOUNT_FUNCTION = .*functions\/v1\/delete-account/);
  assert.ok(backend.includes("callDeleteAccount({ action: 'sendCode' })") && backend.includes('callDeleteAccount({ code: clean })'));
  assert.match(backend, /Authorization: `Bearer \$\{session\.access_token\}`/);
  assert.match(backend, /signOut\(\{ scope: 'local' \}\)/);
  assert.match(backend, /if \(!payload\.scheduled\)/);
  assert.match(backend, /deleteAccount,\n\s+requestAccountRestoreLink,\n\s+restoreAccount,\n\s+sendAccountDeletionCode,/);
  assert.ok(!/async function deleteWorkspace\(/.test(backend), 'no immediate workspace deletion left in the app');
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

test('server requires a valid bearer user and the right e-mail code before anything is scheduled', () => {
  const edge = read('supabase/functions/delete-account/index.ts');
  const userAuth = edge.indexOf('admin.auth.getUser(bearer)');
  const codeCheck = edge.indexOf('sameHex(await deletionCodeHash(userId, code), pending.code_hash)');
  const codeUse = edge.indexOf('.delete().eq("user_id", userId).eq("code_hash", pending.code_hash)');
  const scheduleRow = edge.indexOf('from("account_deletion_schedules").insert(');
  assert.ok(userAuth >= 0 && codeCheck > userAuth && codeUse > codeCheck && scheduleRow > codeUse);
  assert.ok(edge.includes('const CODE_MINUTES = 10;') && edge.includes('const CODE_MAX_ATTEMPTS = 5;') && edge.includes('const CODE_RESEND_SECONDS = 60;'));
  assert.ok(edge.includes('if (pending.attempts >= CODE_MAX_ATTEMPTS)') && edge.includes('Date.parse(pending.expires_at) <= Date.now()'));
  assert.ok(edge.includes('crypto.subtle.importKey("raw", new TextEncoder().encode(serviceKey), { name: "HMAC", hash: "SHA-256" }'), 'only an HMAC of the code is stored');
  assert.ok(edge.includes('"Cache-Control": "no-store"'));
  assert.doesNotMatch(edge, /console\.(log|error)\([^\n]*(\$\{code\}|, code\b|code_hash)/, 'the code is never logged');
  assert.ok(!edge.includes('signInWithPassword') && !edge.includes('jose'), 'no password or provider way left');
  assert.ok(!edge.includes('deleteUser('), 'nothing is deleted at once any more (E4: no "delete now")');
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

test('scheduling freezes every owned workspace through billing, then blocks the account, then e-mails the restore link; a failure undoes it', () => {
  const edge = read('supabase/functions/delete-account/index.ts');
  const row = edge.indexOf('from("account_deletion_schedules").insert(');
  const freeze = edge.indexOf('{ action: "scheduleWorkspaceDeletion", workspaceId: owned.id, confirmed: true, reason: "account" }');
  const ban = edge.indexOf('updateUserById(userId, { ban_duration: BAN_DURATION })');
  const signOut = edge.indexOf('admin.rpc("account_sessions_revoke", { p_user_id: userId })');
  const mail = edge.indexOf('sendAccountEmail(admin, "scheduled"');
  assert.ok(row >= 0 && freeze > row && ban > freeze && signOut > ban && mail > signOut, 'billing needs the session, so the ban comes after it');
  assert.ok(!edge.includes('signOut(bearer, "global")'), 'Auth refuses a logout for a banned user, so the sessions are removed in the database');
  const revoke = read('supabase/migrations/20261211160000_account_sessions_revoke.sql');
  assert.match(revoke, /delete from auth\.sessions where user_id = p_user_id;/);
  assert.match(revoke, /revoke all on function public\.account_sessions_revoke\(uuid\) from public, anon, authenticated;/);
  assert.match(revoke, /grant execute on function public\.account_sessions_revoke\(uuid\) to service_role;/);
  assert.ok(edge.includes('if (skip.has(owned.id)) continue;'), 'a workspace already deleted on its own keeps its own date');
  assert.ok(edge.includes('{ action: "restoreWorkspace", workspaceId, reason: "account" }') && edge.includes('await undo();'));
  assert.match(edge, /const DELETION_DAYS = 30;/);
  assert.match(edge, /const BAN_DURATION = "876000h";/);
  assert.match(edge, /if \(outcome\.body\.code === "extra_unpaid"\)/);
  const billing = read('supabase/functions/billing/index.ts');
  assert.ok(billing.includes('if (body && body.reason === "account") deletionReason = "account";'));
  assert.ok(billing.includes('from("account_deletion_schedules").select("delete_after").eq("user_id", auth.user.id)'), 'the account reason needs the account row, and uses its date');
  assert.ok(billing.includes('if (deletionReason === "workspace") await sendDeletionEmail(admin, "scheduled_owner"'), 'one account e-mail, not one per workspace');
  assert.ok(!billing.includes('action === "deleteWorkspace"'), 'no immediate deletion left');
});

test('restore: a public function, one click, lifts the block first and puts it back if the database part fails', () => {
  const edge = read('supabase/functions/account-restore/index.ts');
  const config = read('supabase/config.toml');
  assert.match(config, /\[functions\.account-restore\]\s*\nverify_jwt = false/);
  const unban = edge.indexOf('updateUserById(row.user_id, { ban_duration: "none" })');
  const restore = edge.indexOf('admin.rpc("account_deletion_restore", { p_user_id: row.user_id })');
  const reban = edge.indexOf('updateUserById(row.user_id, { ban_duration: "876000h" })');
  assert.ok(unban >= 0 && restore > unban && reban > restore);
  assert.ok(edge.includes('.eq("restore_token_hash", await restoreTokenHash(token))'), 'only the hash of the link is looked up');
  assert.ok(edge.includes('return response(req, 200, { sent: true });'), 'the link request answers the same for any address');
  assert.ok(edge.includes('LINK_RESEND_SECONDS * 1000'));
  const auth = read('auth.js');
  assert.ok(auth.includes("window.location.hash.match(/^#restore-account=([0-9a-f]{64})$/i)") && auth.includes('id="restore-confirm"'));
  assert.ok(auth.includes('if (state.mode === \'signin\' && isScheduledAccountError(error))') && auth.includes('renderScheduledAccount(tokenEmail)'));
  const migration = read('supabase/migrations/20261211150000_account_deletion_schedule.sql');
  assert.ok(migration.includes('revoke all on table public.account_deletion_schedules from public, anon, authenticated;') && migration.includes("s.reason = 'account'"));
});

test('the daily job reminds 3 days before and deletes every owned workspace before the account', () => {
  const edge = read('supabase/functions/billing-reconcile/index.ts');
  const start = edge.indexOf('async function deleteScheduledAccount(');
  const workspaces = edge.indexOf('deleteWorkspaceNow({ admin, stripe, projectUrl, serviceKey }, workspace.id, userId)', start);
  const invitations = edge.indexOf('.delete().eq("accepted_user_id", userId)', start);
  const account = edge.indexOf('admin!.auth.admin.deleteUser(userId, false)', start);
  assert.ok(start >= 0 && workspaces > start && invitations > workspaces && account > invitations);
  assert.ok(edge.includes('sendAccountEmail(admin, "reminder"') && edge.includes('admin!.rpc("account_deletions_due")'));
  assert.ok(edge.includes('if (item.reason !== "workspace") continue;'), 'workspaces frozen with an account go with the account');
  for (const copy of ['account-restore', 'billing-reconcile']) {
    assert.equal(read(`supabase/functions/${copy}/account-deletion-email.ts`), read('supabase/functions/delete-account/account-deletion-email.ts'), `${copy} has the same account e-mail file`);
  }
});

test('the account e-mails are written in three languages and escape what they show', async () => {
  const { buildAccountEmail, restoreUrl } = await import('../supabase/functions/delete-account/account-deletion-email.ts');
  const pt = buildAccountEmail({ kind: 'scheduled', language: 'pt-BR', deleteAfter: '2027-01-10T12:00:00Z', actionUrl: 'https://nellio.app/index.html#restore-account=ab' });
  assert.equal(pt.subject, 'Sua conta Nellio está agendada para exclusão');
  assert.ok(pt.text.includes('10 de janeiro de 2027') && pt.text.includes('Restaurar minha conta'));
  assert.equal(buildAccountEmail({ kind: 'reminder', language: 'es', deleteAfter: '2027-01-10T12:00:00Z', actionUrl: 'x' }).subject, 'Su cuenta de Nellio se eliminará el 10 de enero de 2027');
  assert.equal(buildAccountEmail({ kind: 'restored', deleteAfter: '', actionUrl: 'x' }).subject, 'Your Nellio account was restored');
  assert.ok(buildAccountEmail({ kind: 'link', deleteAfter: '', actionUrl: 'https://a/?"<b>' }).html.includes('&quot;&lt;b&gt;'));
  assert.equal(restoreUrl('https://nellio.app/', 'ab'), 'https://nellio.app/index.html#restore-account=ab');
  const plain = buildAccountEmail({ kind: 'restored', language: 'pt-BR', deleteAfter: '', actionUrl: 'x' });
  assert.ok(plain.text.includes('a sua equipe pode trabalhar neles de novo') && !plain.text.includes('plano pago terminou'));
  const told = buildAccountEmail({ kind: 'restored', language: 'pt-BR', deleteAfter: '', actionUrl: 'x', notices: { planEnded: ['Acme <b>'], planChangeCancelled: ['Beta'] } });
  assert.ok(!told.text.includes('a sua equipe pode trabalhar neles de novo'), 'a workspace on Free does not let the team work');
  assert.ok(told.text.includes('O plano pago terminou durante o período de exclusão em: Acme <b>.') && told.html.includes('Acme &lt;b&gt;'));
  assert.ok(told.text.includes('A mudança agendada para o plano Business foi cancelada com a exclusão em: Beta.'));
  assert.ok(told.text.includes('As entrevistas que foram canceladas continuam canceladas'));
  assert.ok(buildAccountEmail({ kind: 'restored', language: 'es', deleteAfter: '', actionUrl: 'x', notices: { planEnded: ['A'] } }).text.includes('El plan de pago terminó'));
});

test('a restore says when a paid plan ended during the 30 days or a scheduled change to Business was cancelled, and changes no plan', () => {
  const billing = read('supabase/functions/billing/index.ts');
  assert.match(billing, /const planEnded = Boolean\(schedule\.restore_renewal\) && !\(existing\?\.status === "active" && periodEnd > Date\.now\(\)\);/);
  assert.ok(billing.includes('.eq("status", "cancelled").gte("finished_at", since)') && billing.includes('Date.parse(schedule.requested_at) - 10 * 60_000'));
  assert.ok(billing.includes('return response(req, 200, { restored: true, renewal, planEnded, planChangeCancelled });'));
  const restore = read('supabase/functions/account-restore/index.ts');
  assert.ok(restore.includes('if (item.restore_renewal && !running) { planEnded.push(nameOf(item.workspace_id)); continue; }'));
  assert.ok(restore.includes('Date.parse(row.requested_at) - 10 * 60_000') && restore.includes('planEnded, planChangeCancelled });'));
  assert.ok(restore.includes('env, notices);'));
  const backend = read('backend.js');
  assert.ok(backend.includes('planEnded: names(payload.planEnded), planChangeCancelled: names(payload.planChangeCancelled)'));
  const auth = read('auth.js');
  assert.ok(auth.includes("if (result.planEnded.length) notes.push(") && auth.includes("if (result.planChangeCancelled.length) notes.push("));
  assert.ok(!auth.includes('and your team can work in them again'), 'the restore screen no longer promises the team access');
  const builder = read('builder.js');
  assert.ok(builder.includes("if (result.planEnded) notes.push(") && builder.includes("if (result.planChangeCancelled) notes.push("));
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
  assert.match(html, /styles\.css\?v=mw3-20261217g/);
  assert.match(html, /backend\.js\?v=mw3-20261217g/);
  assert.match(html, /auth\.js\?v=mw3-20261217g/);
  assert.match(html, /builder\.js\?v=mw3-20261217g/);
});

test('a sign-up refused because the e-mail has an account also offers a restore link (same answer for any address)', () => {
  const auth = fs.readFileSync(path.join(__dirname, '..', 'auth.js'), 'utf8');
  assert.match(auth, /existingAccountEmail = state\.mode === 'signup' && \/User already registered\|already been registered\|email_exists\/i\.test/);
  const block = auth.slice(auth.indexOf("id=\"signup-restore-link\""), auth.indexOf("if (!isInvite && state.mode === 'signin')"));
  assert.match(block, /requestAccountRestoreLink\(address\)/);
  assert.match(block, /If this account is scheduled for deletion, we sent a restore link to \{email\}/);
  assert.match(auth, /t\('Is this account scheduled for deletion\?'\)/);
});
