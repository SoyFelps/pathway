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
  for (const file of ['google-auth-config.js', 'auth.js', 'backend.js']) assert.equal(/GOCSPX-/.test(read(file)), false, `${file}: no Google client secret`);
});

test('Continue with Google: official button with a hashed nonce, ID token checked by Supabase, CAPTCHA token passed on', () => {
  const auth = read('auth.js'), backend = read('backend.js');
  assert.ok(auth.includes("script.src = 'https://accounts.google.com/gsi/client'"));
  assert.ok(auth.includes('window.google.accounts.id.initialize({ client_id: googleClientId(), nonce: hashed'));
  assert.ok(auth.includes('window.google.accounts.id.renderButton(container'));
  assert.ok(auth.includes('if (busy || !idToken || rawNonce !== googleNonce) return;'));
  assert.ok(auth.includes('window.PathwayBackend.signInWithGoogle(idToken, rawNonce, captchaToken)'));
  assert.ok(backend.includes("client.auth.signInWithIdToken({ provider: 'google', token: idToken, nonce, ...(captchaToken ? { options: { captchaToken } } : {}) })"));
  // no Client ID = no button at all
  assert.ok(auth.includes("if (!googleClientId()) return '';"));
  // the button cannot load: plain redirect, keeping the invitation in the tab
  assert.ok(auth.includes('googleFallbackButton(container)'));
  assert.ok(backend.includes("client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin + window.location.pathname } })"));
  assert.ok(auth.includes('sessionStorage.setItem(GOOGLE_INVITE_KEY, inviteToken)') && auth.includes('sessionStorage.getItem(GOOGLE_INVITE_KEY)'));
});

test('an invitation for another e-mail is refused BEFORE signing in, so no account is created', () => {
  const auth = read('auth.js');
  const handler = auth.slice(auth.indexOf('async function onGoogleCredential'), auth.indexOf('function noteGoogleLinked'));
  assert.ok(handler.indexOf('emailInGoogleToken(idToken) !== invited') < handler.indexOf('signInWithGoogle('));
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
