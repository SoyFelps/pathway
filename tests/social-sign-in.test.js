const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
// The committed version (the local copy holds the staging client and is hidden with skip-worktree).
const committed = file => { try { return execSync(`git show HEAD:${file}`, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { return read(file); } };
// Google and Microsoft share one code path in auth.js (plano-login-google.md, plano-login-microsoft.md).

test('the Google and Microsoft Client IDs are public config loaded before auth.js; no client secret anywhere', () => {
  const html = read('index.html');
  const at = file => html.indexOf(file);
  for (const file of ['google-auth-config.js', 'microsoft-auth-config.js']) assert.ok(at(file) > 0 && at(file) < at('auth.js'), file);
  const googleId = (committed('google-auth-config.js').match(/clientId:\s*'([^']*)'/) || [])[1];
  assert.ok(googleId === '' || /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(googleId), 'empty, or a Google web Client ID');
  const microsoftId = (committed('microsoft-auth-config.js').match(/clientId:\s*'([^']*)'/) || [])[1];
  assert.ok(microsoftId === '' || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(microsoftId), 'empty, or a Microsoft Application (client) ID');
  for (const file of ['google-auth-config.js', 'microsoft-auth-config.js', 'auth.js', 'backend.js', 'google-callback.html']) {
    assert.equal(/GOCSPX-/.test(read(file)), false, `${file}: no Google client secret`);
  }
  // (backend.js has Stripe's checkout client_secret, which is not a sign-in secret)
  for (const file of ['google-auth-config.js', 'microsoft-auth-config.js', 'google-callback.html']) assert.equal(/client_secret|clientSecret|secret:/i.test(committed(file)), false, `${file}: no client secret`);
});

test('our own buttons (follow the theme, never show who was signed in) open the provider with a state and a hashed nonce', () => {
  const auth = read('auth.js'), backend = read('backend.js'), css = read('styles.css');
  assert.equal(auth.includes('accounts.google.com/gsi/client'), false);
  assert.ok(auth.includes('<button class="auth-google-button" id="auth-google-button" type="button" data-oauth-provider="google">'));
  assert.ok(auth.includes('<button class="auth-google-button" id="auth-microsoft-button" type="button" data-oauth-provider="microsoft">'));
  assert.ok(auth.indexOf('id="auth-google-button"') < auth.indexOf('id="auth-microsoft-button"'), 'Microsoft below Google (M3)');
  assert.ok(/\.auth-google-button\{[^}]*background:var\(--surface\);color:var\(--text-strong\)/.test(css), 'colours from the theme tokens');
  assert.ok(auth.includes("'https://accounts.google.com/o/oauth2/v2/auth?'"));
  assert.ok(auth.includes("'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?'"), 'personal and work accounts, no tenant limit (M1, M5)');
  assert.ok(auth.includes("query.set('response_mode', 'fragment')"));
  for (const part of ["response_type: 'id_token'", "scope: 'openid email profile'", 'nonce: pending.hashed', 'state: pending.state', "prompt: 'select_account'"]) assert.ok(auth.includes(part), part);
  assert.ok(auth.includes("redirect_uri: new URL('google-callback.html', window.location.href).href"));
  // the window opens inside the click (nothing awaited before window.open), else the whole page goes
  const start = auth.slice(auth.indexOf('function startOAuthSignIn('), auth.indexOf('async function onOAuthResult'));
  assert.equal(/await /.test(start), false);
  assert.ok(start.includes("window.open(url, 'nellio-google'") && start.includes('window.location.assign(url)'));
  assert.ok(start.includes('JSON.stringify({ state: pending.state, nonce: pending.nonce, provider })'), 'the full-page way remembers the provider');
  assert.ok(auth.includes('if (!pending || !result.state || result.state !== pending.state || !pending.provider) return;'));
  assert.ok(auth.includes('await onOAuthCredential(pending.provider, result.idToken, pending.nonce)'));
  assert.ok(auth.includes('window.PathwayBackend.signInWithProvider(provider, idToken, rawNonce, captchaToken)'));
  assert.ok(backend.includes("client.auth.signInWithIdToken({ provider: provider === 'microsoft' ? 'azure' : 'google', token: idToken, nonce, ...(captchaToken ? { options: { captchaToken } } : {}) })"));
  assert.ok(auth.includes("if (!providers.length) return '';"), 'no Client ID = no button');
  assert.ok(auth.includes("if (googleClientId()) buttons.push(") && auth.includes("if (microsoftClientId()) buttons.push("));
  assert.ok(auth.includes('sessionStorage.setItem(GOOGLE_INVITE_KEY, inviteToken)') && auth.includes('sessionStorage.getItem(GOOGLE_INVITE_KEY)'));
});

test('google-callback.html only hands the answer to a Nellio tab of the same address and cleans the address bar', () => {
  const page = read('google-callback.html');
  assert.ok(page.includes('<meta name="robots" content="noindex">'));
  assert.ok(page.includes("history.replaceState(null, '', location.pathname)"));
  assert.ok(page.includes("new BroadcastChannel('nellio-google-sign-in')"));
  assert.ok(page.includes("pending.state === result.state"), 'the full-page return is used only for the state this tab kept');
  assert.equal(/fetch\(|XMLHttpRequest|<script src=/.test(page), false, 'sends nothing anywhere');
  const auth = read('auth.js');
  assert.ok(auth.includes("new BroadcastChannel('nellio-google-sign-in')") && auth.includes("'nellio-google-redirect'") && auth.includes("'nellio-google-result'"));
});

test('an invitation for another e-mail, or a Microsoft account with no e-mail, is refused BEFORE signing in, so no account is created', () => {
  const auth = read('auth.js');
  const handler = auth.slice(auth.indexOf('async function onOAuthCredential'), auth.indexOf('const SUPABASE_PROVIDER'));
  const signIn = handler.indexOf('signInWithProvider(');
  assert.ok(handler.indexOf('tokenEmail !== invited') > 0 && handler.indexOf('tokenEmail !== invited') < signIn);
  assert.ok(handler.indexOf("provider === 'microsoft' && !tokenEmail") > 0 && handler.indexOf("provider === 'microsoft' && !tokenEmail") < signIn, 'decision M4');
});

test('one e-mail = one account: the messages point to every way in, and linking a provider is announced once', () => {
  const auth = read('auth.js'), builder = read('builder.js');
  assert.ok(auth.includes('Sign in with your password or with Google. If you do not remember the password, use “Forgot your password?”.'));
  assert.ok(auth.includes('Sign in with your password, Google or Microsoft. If you do not remember the password, use “Forgot your password?”.'));
  assert.ok(auth.includes('If you created your account with Google, use “Continue with Google”, or create a password with “Forgot your password?”.'));
  assert.ok(auth.includes("const SUPABASE_PROVIDER = { google: 'google', microsoft: 'azure' };"));
  assert.ok(auth.includes("'nellio-' + provider + '-linked-seen-' + user.id"));
  assert.ok(builder.includes("showToast(t('This email already had a Nellio account. We connected {provider} to it: now you can sign in either way.'"));
});

test('an account created with Google or Microsoft is asked for a workspace name once (decision D3)', () => {
  const builder = read('builder.js');
  const fn = builder.slice(builder.indexOf('function afterGoogleSignIn()'), builder.indexOf('function renderNoWorkspace()'));
  assert.ok(fn.includes("['google', 'azure'].includes(user?.app_metadata?.provider)") && fn.includes('!myWorkspaces.length') && fn.includes('showNewWorkspace()'));
  assert.ok(fn.includes("localStorage.setItem(askedKey, '1')"));
});

test('create password: "Send code" comes before the code field, and a code of 6 to 10 digits is accepted (the length is a Supabase setting)', () => {
  const auth = read('auth.js'), backend = read('backend.js');
  const dialog = auth.slice(auth.indexOf('function showPasswordDialog'), auth.indexOf('// The session ended for inactivity'));
  assert.ok(dialog.indexOf('id="password-send-code"') < dialog.indexOf('id="password-code"'));
  assert.ok(dialog.includes('maxlength="10" pattern="[0-9]{6,10}"'));
  assert.ok(dialog.includes("!/^\\d{6,10}$/.test(codeInput.value.replace(/\\s+/g, ''))"));
  assert.ok(backend.includes("const nonce = String(code || '').replace(/\\s+/g, '');"));
  assert.ok(backend.includes("if (!/^\\d{6,10}$/.test(nonce)) throw new Error(t('Enter the code we sent to your email.'));"));
  const check = /^\d{6,10}$/;
  assert.ok(check.test('32973766') && check.test('123456') && !check.test('12345') && !check.test('12a456'));
  assert.equal(/6-digit/.test(auth + backend), false);
});

test('Settings shows Microsoft (only where offered) and the database tells whether it is connected', () => {
  const builder = read('builder.js'), backend = read('backend.js');
  assert.ok(builder.includes('window.PATHWAY_MICROSOFT_AUTH && window.PATHWAY_MICROSOFT_AUTH.clientId ?') && builder.includes('id="settings-has-microsoft"'));
  assert.ok(backend.includes('hasMicrosoft: Boolean(row && row.has_microsoft)'));
  const sql = read('supabase/migrations/20261211100000_sign_in_methods_microsoft.sql');
  assert.ok(sql.includes("i.provider = 'azure') as has_microsoft") && sql.includes('security definer') && sql.includes("set search_path to ''"));
  assert.ok(sql.includes('revoke all on function public.my_sign_in_methods() from public, anon, authenticated;') && sql.includes('grant execute on function public.my_sign_in_methods() to authenticated;'));
});

test('delete account without a password: confirmed by a Google or Microsoft sign-in of at most 5 minutes, checked on the server', () => {
  const edge = read('supabase/functions/delete-account/index.ts');
  assert.ok(edge.includes('const viaProvider = body.method === "google" || body.method === "microsoft";'));
  assert.ok(edge.includes('if (!viaProvider && (!password || password.length > 1024))'), 'the password way is unchanged');
  assert.ok(edge.includes('google: {\n    identity: "google",') && edge.includes('microsoft: {\n    identity: "azure",'));
  assert.ok(edge.includes('identity.provider === rule.identity'), 'the account must be connected to that provider');
  assert.ok(edge.includes('asUser.rpc("my_sign_in_methods")') && edge.includes('row.has_password !== false'), 'only an account with NO password');
  assert.ok(edge.includes('const CONFIRMATION_SECONDS = 5 * 60;'));
  assert.ok(edge.includes('entry.method === "oauth"') && edge.includes('now - entry.timestamp <= CONFIRMATION_SECONDS'));
  // Owner, 2026-12-10: the provider's own token must prove the password was TYPED in the last 5 minutes (not an open session).
  assert.ok(edge.includes('import { createRemoteJWKSet, jwtVerify } from "npm:jose@5";'));
  assert.ok(edge.includes('jwtVerify(idToken, rule.keys, { audience: rule.audiences, clockTolerance: 60 })'), 'signature, audience and expiry');
  assert.ok(edge.includes('subjects.has(String(claims.sub || ""))') && edge.includes('rule.issuerOk(String(claims.iss || ""))'), 'the identity connected to THIS account');
  assert.ok(edge.includes('now - authTime > CONFIRMATION_SECONDS'), 'auth_time at most 5 minutes old');
  assert.ok(!/console\.log\([^)]*(claims\.sub|claims\.email|idToken)/.test(edge), 'the token and who it is are never logged');
  const order = ['admin.auth.getUser(bearer)', 'providerConfirmationProblem(String(body.method), bearer, auth.user, typeof body.idToken', '.from("workspaces").select("id,name")'].map(text => edge.indexOf(text));
  assert.ok(order.every(at => at > 0) && order[0] < order[1] && order[1] < order[2]);
});

test('delete account dialog: provider way only for accounts with no password, and the e-mail is checked before signing in', () => {
  const auth = read('auth.js');
  assert.ok(auth.includes('if (!form.isConnected || submitting || !methods || methods.hasPassword) return;'));
  assert.ok(auth.includes("if (methods.hasGoogle && googleClientId()) viaProviders.push('google');") && auth.includes("if (methods.hasMicrosoft && microsoftClientId()) viaProviders.push('microsoft');"));
  assert.ok(auth.includes('newOAuthPending({ loginHint: email, reauth: true, onResult: onProviderConfirmation })'));
  const start = auth.indexOf('async function onProviderConfirmation');
  const body = auth.slice(start, auth.indexOf('const openProviderConfirmation', start));
  assert.ok(body.indexOf('emailInIdToken(result.idToken)') < body.indexOf('signInWithProvider('), 'another account never signs in');
  assert.ok(body.includes("deleteAccount('', '', provider, result.idToken)"));
  assert.ok(/permanently deleted\.'\)\);\n\s+\/\/[^\n]*\n\s+window\.scrollTo\(0, 0\);/.test(auth), 'after deleting, the sign-in screen opens at the top');
  assert.ok(auth.includes("if (pending.reauth) { query.set('max_age', '0'); if (pending.provider === 'microsoft') query.set('prompt', 'login'); }"), 'the provider asks for its password again');
  assert.ok(auth.includes('if (pending.onResult) { pending.onResult(result, pending.nonce, pending.provider); return; }'));
});

test('"Last used" tag: only the way of signing in is remembered, in this browser, and shown on the Sign in screen', () => {
  const auth = read('auth.js'), css = read('styles.css');
  assert.ok(auth.includes("const LAST_METHOD_KEY = 'nellio-last-sign-in-method';"));
  assert.ok(auth.includes("if (state.mode !== 'signin') return '';"), 'never on Create account');
  assert.ok(auth.includes("return method === 'google' || method === 'microsoft' || method === 'email' ? method : '';"), 'nothing else is read back');
  assert.ok(auth.includes('rememberSignInMethod(provider);') && auth.includes("rememberSignInMethod('email');"));
  assert.equal((auth.match(/LAST_METHOD_KEY/g) || []).length, 3, 'only written and read here, never sent anywhere');
  assert.ok(auth.includes('class="ws-badge ws-badge-current auth-last-used"'), 'reuses the existing badge');
  assert.ok(css.includes('.auth-google-button .auth-last-used{position:absolute;'));
});

test('"Last used": a provider sign-in records its provider, the password sign-in records email, never the other way round', () => {
  const auth = read('auth.js');
  const start = auth.indexOf('async function onOAuthCredential');
  const handler = auth.slice(start, auth.indexOf('const SUPABASE_PROVIDER', start));
  assert.ok(handler.includes('rememberSignInMethod(provider);'));
  assert.equal(handler.includes("rememberSignInMethod('email')"), false, 'a provider sign-in must not record email');
  assert.equal((auth.match(/rememberSignInMethod\('email'\)/g) || []).length, 1);
  assert.ok(/PathwayBackend\.signIn\(state\.email, state\.password, captchaToken\);\s*if \(error\) throw error;\s*rememberSignInMethod\('email'\);/.test(auth), 'email is recorded right after a successful password sign-in');
});
