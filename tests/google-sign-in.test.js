const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
// The committed version (the local copy holds the staging client and is hidden with skip-worktree).
const committed = file => { try { return execSync(`git show HEAD:${file}`, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { return read(file); } };

test('the Google Client ID is public config loaded before auth.js; no client secret anywhere', () => {
  const html = read('index.html');
  const at = name => html.indexOf(`${name}?v=`);
  assert.ok(at('google-auth-config.js') > 0 && at('google-auth-config.js') < at('auth.js'));
  const config = committed('google-auth-config.js');
  const id = (config.match(/clientId: '([^']*)'/) || [])[1];
  assert.ok(id === '' || /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(id), 'empty, or a Google web Client ID');
  for (const file of ['google-auth-config.js', 'auth.js', 'backend.js', 'google-callback.html']) assert.equal(/GOCSPX-/.test(read(file)), false, `${file}: no Google client secret`);
});

test('Continue with Google: our own button (follows the theme, never shows who was signed in) opens Google with a state and a hashed nonce', () => {
  const auth = read('auth.js'), backend = read('backend.js'), css = read('styles.css');
  // no ready-made Google button: it showed "Sign in as <name>" and kept its own colours
  assert.equal(auth.includes('accounts.google.com/gsi/client'), false);
  assert.ok(auth.includes('<button class="auth-google-button" id="auth-google-button" type="button">'));
  assert.ok(/\.auth-google-button\{[^}]*background:var\(--surface\);color:var\(--text-strong\)/.test(css), 'colours from the theme tokens');
  assert.ok(auth.includes("'https://accounts.google.com/o/oauth2/v2/auth?'"));
  for (const part of ["response_type: 'id_token'", "scope: 'openid email profile'", 'nonce: pending.hashed', 'state: pending.state', "prompt: 'select_account'"]) assert.ok(auth.includes(part), part);
  assert.ok(auth.includes("redirect_uri: new URL('google-callback.html', window.location.href).href"));
  // the window opens inside the click (nothing awaited before window.open), else the whole page goes
  const start = auth.slice(auth.indexOf('function startGoogleSignIn()'), auth.indexOf('async function onGoogleResult'));
  assert.equal(/await /.test(start), false);
  assert.ok(start.includes("window.open(url, 'nellio-google'") && start.includes('window.location.assign(url)'));
  // the answer counts only with the state this tab made; Supabase checks the ID token and the nonce
  assert.ok(auth.includes('if (!pending || !result.state || result.state !== pending.state) return;'));
  assert.ok(auth.includes('await onGoogleCredential(result.idToken, pending.nonce)'));
  assert.ok(auth.includes('window.PathwayBackend.signInWithGoogle(idToken, rawNonce, captchaToken)'));
  assert.ok(backend.includes("client.auth.signInWithIdToken({ provider: 'google', token: idToken, nonce, ...(captchaToken ? { options: { captchaToken } } : {}) })"));
  assert.ok(auth.includes("if (!googleClientId()) return '';"), 'no Client ID = no button');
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

test('an invitation for another e-mail is refused BEFORE signing in, so no account is created', () => {
  const auth = read('auth.js');
  const handler = auth.slice(auth.indexOf('async function onGoogleCredential'), auth.indexOf('function noteGoogleLinked'));
  assert.ok(handler.indexOf('emailInGoogleToken(idToken) !== invited') > 0 && handler.indexOf('emailInGoogleToken(idToken) !== invited') < handler.indexOf('signInWithGoogle('));
});

test('one e-mail = one account: the messages point to both ways in, and linking Google is announced once', () => {
  const auth = read('auth.js'), builder = read('builder.js');
  assert.ok(auth.includes('Sign in with your password or with Google. If you do not remember the password, use “Forgot your password?”.'));
  assert.ok(auth.includes('If you created your account with Google, use “Continue with Google”, or create a password with “Forgot your password?”.'));
  assert.ok(auth.includes("identities.some(identity => identity.provider === 'email')") && auth.includes("'nellio-google-linked-seen-' + user.id"));
  assert.ok(builder.includes("showToast(t('This email already had a Nellio account. We connected Google to it: now you can sign in either way.'), 7000)"));
});

test('an account created with Google is asked for a workspace name once (decision D3)', () => {
  const builder = read('builder.js');
  const fn = builder.slice(builder.indexOf('function afterGoogleSignIn()'), builder.indexOf('function renderNoWorkspace()'));
  assert.ok(fn.includes("user?.app_metadata?.provider === 'google'") && fn.includes('!myWorkspaces.length') && fn.includes('showNewWorkspace()'));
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
  // and the check really works
  const check = /^\d{6,10}$/;
  assert.ok(check.test('32973766') && check.test('123456') && !check.test('12345') && !check.test('12a456'));
  assert.equal(/6-digit/.test(auth + backend), false);
});

test('delete account without a password: confirmed by a Google sign-in of at most 5 minutes, checked on the server', () => {
  const edge = read('supabase/functions/delete-account/index.ts');
  assert.ok(edge.includes('const viaGoogle = body.method === "google";'));
  assert.ok(edge.includes('if (!viaGoogle && (!password || password.length > 1024))'), 'the password way is unchanged');
  assert.ok(edge.includes('identity.provider === "google"'), 'the account must be connected to Google');
  assert.ok(edge.includes('asUser.rpc("my_sign_in_methods")') && edge.includes('row.has_password !== false'), 'only an account with NO password');
  assert.ok(edge.includes('const GOOGLE_CONFIRMATION_SECONDS = 5 * 60;'));
  assert.ok(edge.includes('entry.method === "oauth"') && edge.includes('now - entry.timestamp <= GOOGLE_CONFIRMATION_SECONDS'));
  // the Google check runs after the session was verified by Supabase Auth and before anything is deleted
  const order = ['admin.auth.getUser(bearer)', 'googleConfirmationProblem(bearer, auth.user)', '.from("workspaces").select("id,name")'].map(text => edge.indexOf(text));
  assert.ok(order.every(at => at > 0) && order[0] < order[1] && order[1] < order[2]);
});

test('delete account dialog: Google way only for accounts with no password, and the Google e-mail is checked before signing in', () => {
  const auth = read('auth.js');
  assert.ok(auth.includes('methods.hasPassword || !methods.hasGoogle) return;'));
  assert.ok(auth.includes('loginHint: email, onResult: onGoogleConfirmation'));
  const start = auth.indexOf('async function onGoogleConfirmation');
  const body = auth.slice(start, auth.indexOf('passwordInput.addEventListener', start));
  assert.ok(body.indexOf('emailInGoogleToken(result.idToken)') < body.indexOf('signInWithGoogle('), 'another Google account never signs in');
  assert.ok(body.includes("deleteAccount('', '', 'google')"));
  assert.ok(auth.includes('if (pending.onResult) { pending.onResult(result, pending.nonce); return; }'));
});

test('"Last used" tag: only the way of signing in is remembered, in this browser, and shown on the Sign in screen', () => {
  const auth = read('auth.js'), css = read('styles.css');
  assert.ok(auth.includes("const LAST_METHOD_KEY = 'nellio-last-sign-in-method';"));
  assert.ok(auth.includes("if (state.mode !== 'signin') return '';"), 'never on Create account');
  assert.ok(auth.includes("return method === 'google' || method === 'email' ? method : '';"), 'nothing else is read back');
  assert.ok(auth.includes("rememberSignInMethod('google');") && auth.includes("rememberSignInMethod('email');"));
  assert.equal((auth.match(/LAST_METHOD_KEY/g) || []).length, 3, 'only written and read here, never sent anywhere');
  assert.ok(auth.includes('class="ws-badge ws-badge-current auth-last-used"'), 'reuses the existing badge');
  assert.ok(css.includes('.auth-google-button .auth-last-used{position:absolute;'));
});

test('"Last used": Google sign-in records google, the password sign-in records email, never the other way round', () => {
  const auth = read('auth.js');
  const googleStart = auth.indexOf('async function onGoogleCredential');
  const google = auth.slice(googleStart, auth.indexOf('function noteGoogleLinked', googleStart));
  assert.ok(google.includes("rememberSignInMethod('google');"));
  assert.equal(google.includes("rememberSignInMethod('email')"), false, 'a Google sign-in must not record email');
  assert.equal((auth.match(/rememberSignInMethod\('email'\)/g) || []).length, 1);
  assert.ok(/PathwayBackend\.signIn\(state\.email, state\.password, captchaToken\);\s*if \(error\) throw error;\s*rememberSignInMethod\('email'\);/.test(auth), 'email is recorded right after a successful password sign-in');
});
