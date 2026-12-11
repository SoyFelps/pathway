/* Pathway account screens and Supabase Auth bootstrap. */
(function () {
  const root = document.getElementById('app');
  const modalRoot = document.getElementById('modal-root');
  // Interface language (i18n.js). Before sign-in there is no profile yet: the language comes from the browser or from the
  // choice made on this screen (kept in the browser and copied to the profile at the first sign-in, see builder.js).
  const I18N = window.PathwayI18n;
  const t = (text, vars) => (I18N ? I18N.t(text, vars) : String(text));
  const tn = (one, other, count, vars) => (I18N ? I18N.tn(one, other, count, vars) : String(count === 1 ? one : other).replace('{count}', count));
  const esc = value => window.PathwayCore.esc(value);
  let onAuthenticated = null;
  let busy = false;
  let state = { mode: 'signup', workspaceName: '', firstName: '', lastName: '', email: '', password: '' };
  let inviteToken = '';
  let invitePreview = null;

  function getInviteToken() {
    const query = new URLSearchParams(window.location.search);
    const fromQuery = query.get('team_invite');
    if (fromQuery) return fromQuery;
    const hash = window.location.hash.replace(/^#/, '');
    const fromHash = new URLSearchParams(hash).get('team-invite') || '';
    if (fromHash) return fromHash;
    // Back from the Google or Microsoft redirect fallback, which can only return to the bare address: the invitation was kept in this tab.
    let kept = '';
    try { kept = sessionStorage.getItem(GOOGLE_INVITE_KEY) || ''; sessionStorage.removeItem(GOOGLE_INVITE_KEY); } catch (_) { /* storage blocked */ }
    return kept;
  }
  const GOOGLE_INVITE_KEY = 'nellio-google-invite';
  const GOOGLE_LINKED_KEY = 'nellio-google-linked';
  function clearInviteUrl() {
    window.history.replaceState({}, '', window.location.pathname);
    inviteToken = '';
  }
  function showLoading() {
    root.innerHTML = `<main class="loading-screen"><div class="loading-card"><span>${t('Opening your workspace…')}</span></div></main>`;
  }
  function friendlyError(error) {
    const message = String(error && error.message || error || 'Something went wrong.');
    if (/Invalid login credentials/i.test(message)) return microsoftClientId() ? t('That email and password do not match. If you created your account with Google or Microsoft, use its button, or create a password with “Forgot your password?”.') : googleClientId() ? t('That email and password do not match. If you created your account with Google, use “Continue with Google”, or create a password with “Forgot your password?”.') : t('That email and password do not match. Check them and try again.');
    if (/User already registered|already been registered|email_exists/i.test(message)) return microsoftClientId() ? t('An account with this email already exists. Sign in with your password, Google or Microsoft. If you do not remember the password, use “Forgot your password?”.') : googleClientId() ? t('An account with this email already exists. Sign in with your password or with Google. If you do not remember the password, use “Forgot your password?”.') : t('An account with this email already exists. Sign in or reset your password.');
    if (/provider.*(not enabled|disabled)|Unsupported provider/i.test(message)) return t('Sign-in with {provider} is not available right now. Use your email and password.', { provider: providerName(lastOAuthProvider) });
    if (/nonce|id_token|ID token/i.test(message)) return t('{provider} sign-in did not finish. Please try again.', { provider: providerName(lastOAuthProvider) });
    if (/Password should be at least/i.test(message)) return t('Choose a longer password and try again.');
    // Supabase asks the same address to wait between e-mails: "For security purposes, you can only request this after 12 seconds."
    const wait = message.match(/only request this after (\d+) seconds?/i);
    if (wait) return t('For security, wait {seconds} seconds before asking again.', { seconds: wait[1] });
    // Supabase CAPTCHA protection refused the request (the token was missing, expired or already used).
    if (/captcha/i.test(message)) return t('We could not confirm that you are not a robot. Please try again.');
    if (/rate limit/i.test(message)) return t('Too many attempts in a short time. Please wait a moment and try again.');
    if (/Failed to fetch|NetworkError/i.test(message)) return t('Could not reach the account service. Check your connection and try again.');
    return t(message);
  }
  // Shown under the main button: using Pathway means accepting the Terms of Use and the Privacy Policy (legal.html).
  function legalConsentHtml(action) {
    const terms = `<a href="legal.html#terms" target="_blank" rel="noopener">${t('Terms of Use')}</a>`;
    const privacy = `<a href="legal.html#privacy" target="_blank" rel="noopener">${t('Privacy Policy')}</a>`;
    return action === 'signup'
      ? t('By creating an account, you agree to our {terms} and {privacy}.', { terms, privacy })
      : t('By signing in, you agree to our {terms} and {privacy}.', { terms, privacy });
  }
  // A small language choice on the sign-in screens (there is no profile yet). Choosing redraws the screen.
  // Light / dark button in the top corner of the sign-in screens (drawn and handled by theme.js).
  function themeButtonHtml() {
    return window.NellioTheme ? window.NellioTheme.buttonHtml(t('Switch to light mode'), t('Switch to dark mode')) : '';
  }
  function languagePickerHtml() {
    if (!I18N) return '';
    const options = [`<option value="">${t('Automatic ({language})', { language: I18N.NAMES[I18N.browserLanguage()] })}</option>`]
      .concat(I18N.SUPPORTED.map(code => `<option value="${code}" lang="${code}"${I18N.preference === code ? ' selected' : ''}>${I18N.NAMES[code]}</option>`));
    return `<div class="auth-language"><label for="auth-language">${t('Language')}</label><select class="select-input" id="auth-language">${options.join('')}</select></div>`;
  }
  function bindLanguagePicker(redraw) {
    const select = root.querySelector('#auth-language');
    if (!select) return;
    select.value = I18N.preference || '';
    select.addEventListener('change', () => { captureForm(); I18N.setPreference(select.value || null); redraw(); });
  }
  // "How it works" and plans, shown below the sign-in / sign-up screen.
  function howItWorksHtml() {
    const row = (number, title, text, art) => '<li class="how-row"><div class="how-copy"><span class="how-num">' + t('Step {number}', { number }) + '</span><h3>' + title + '</h3><p>' + text + '</p></div><div class="how-art" aria-hidden="true">' + art + '</div></li>';
    const art = {
      build: `<div class="mk"><div class="mk-step mk-fixed"><span class="mk-tag">${t('Fixed start')}</span><strong>${t('Your details')}</strong><small>${t('Name · Email · Resume')}</small></div><i class="mk-line"></i><div class="mk-step"><span class="mk-tag">${t('Short answer')}</span><strong>${t('Tell us about your experience')}</strong></div><i class="mk-line"></i><div class="mk-step"><span class="mk-tag">${t('Single choice')}</span><strong>${t('Can you work remotely?')}</strong></div><div class="mk-add">+ ${t('Add a step')}</div></div>`,
      branch: `<div class="mk"><div class="mk-step"><span class="mk-tag">${t('Single choice')}</span><strong>${t('Do you have the right to work in Brazil?')}</strong></div><div class="mk-split"><div class="mk-path"><span class="mk-opt">${t('Yes')}</span><i class="mk-arrow"></i><div class="mk-step mk-ok"><strong>${t('Next question')}</strong></div></div><div class="mk-path"><span class="mk-opt">${t('No')}</span><i class="mk-arrow"></i><div class="mk-step mk-end"><strong>${t('Not a match this time')}</strong></div></div></div></div>`,
      preview: `<div class="mk mk-center"><div class="mk-phone"><div class="mk-progress"><i></i></div><small>${t('Question 2 of 4')}</small><strong>${t('Can you work remotely?')}</strong><div class="mk-radio is-on"><b></b>${t('Yes')}</div><div class="mk-radio"><b></b>${t('No')}</div><div class="mk-btn">${t('Continue')}</div></div></div>`,
      publish: `<div class="mk"><div class="mk-share"><span class="mk-status"><i></i>${t('Published')}</span><strong>Product Designer</strong><div class="mk-url"><span>…/apply.html#id=7c2f9e41</span><b>${t('Copy link')}</b></div><small>${t('Edit anytime and publish the changes to the same link.')}</small></div></div>`,
      review: `<div class="mk"><div class="mk-boardtop"><span>${t('Applicants')}</span><span class="mk-bell"><svg viewBox="0 0 24 24"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg><b>2</b></span></div><div class="mk-cols"><div class="mk-col"><h4>${t('New')}</h4><div class="mk-card"><i></i><i></i></div><div class="mk-card"><i></i><i></i></div></div><div class="mk-col"><h4>${t('Promising')}</h4><div class="mk-card"><i></i><i></i></div></div><div class="mk-col"><h4>${t('Approved')}</h4><div class="mk-card"><i></i><i></i></div></div></div></div>`
    };
    const check = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    const feature = text => '<li>' + check + text + '</li>';
    return '<section class="auth-info" id="how-it-works" aria-labelledby="how-title"><div class="auth-info-inner">'
      + `<div class="eyebrow">${t('How it works')}</div><h2 id="how-title">${t('From a blank page to a shared job link')}</h2>`
      + `<p class="auth-info-lead">${t('Design the application once, publish it as a link and review everyone who applies in one private workspace.')}</p>`
      + '<ol class="how-rows">'
      + row(1, t('Build your flow'), t('Start with the role: job title, company and description. Then lay out your application on a visual canvas, one step at a time: short answers, single choice or multiple choice.'), art.build)
      + row(2, t('Branch on answers'), t('Connect the steps so each answer leads somewhere: ask a follow-up, move on, or end the application early with a polite “not a match this time” screen.'), art.branch)
      + row(3, t('Preview as a candidate'), t('Walk through your flow exactly as a candidate will see it, and fix anything before anyone else does.'), art.preview)
      + row(4, t('Publish and share'), t('Publish to get a stable public link for the role and share it anywhere. Edit later and publish the changes to the same link, or unpublish whenever you like.'), art.publish)
      + row(5, t('Review candidates'), t('Candidates upload a resume and get a confirmation e-mail. You see them on a private board, move them between stages and get a notification when new people apply.'), art.review)
      + '</ol>'
      + `<div class="eyebrow auth-info-plans-eyebrow">${t('Plans')}</div><h2 id="plans-title">${t('Start free. Upgrade when you are ready to publish.')}</h2>`
      + `<p class="auth-info-lead">${t('Building is free. Publishing a job and receiving applications needs a paid plan.')}</p>`
      + window.PathwayCore.planCardsHtml({ t, tn, esc }, { free: `<button class="btn btn-primary plan-cta" id="start-free" type="button">${t('Start for free')}</button>` })
      + `<p class="plan-note">${t('Start free and upgrade from My Plan inside the app whenever you are ready to publish.')}</p>`
      + '</div></section>';
  }
  function renderAuth(errorMessage = '', successMessage = '') {
    const isInvite = Boolean(inviteToken && invitePreview);
    const email = state.email || (isInvite ? invitePreview.invitedEmail : '');
    const workspace = isInvite ? esc(invitePreview.workspaceName) : '';
    const eyebrow = isInvite ? t('Workspace invitation') : state.mode === 'signup' ? t('Get started') : t('Welcome back');
    const heading = isInvite ? t('Join {workspace}', { workspace }) : state.mode === 'signup' ? t('Create your account') : t('Sign in to Nellio');
    const intro = isInvite ? t('Use the invited email address to join {workspace}. You can belong to several workspaces and create your own whenever you like.', { workspace }) : state.mode === 'signup' ? t('Start with a private workspace for your company.') : t('Pick up where you left off.');
    const submitLabel = busy ? t('Please wait…') : state.mode === 'signup' ? (isInvite ? t('Create account and join') : t('Create account')) : (isInvite ? t('Sign in and join') : t('Sign in'));
    const legal = isInvite
      ? t('Nellio will only add you to the invited workspace after you confirm the invited email address. You can leave later without deleting your account.') + (state.mode === 'signup' ? ' ' + legalConsentHtml('signup') : '')
      : legalConsentHtml(state.mode === 'signup' ? 'signup' : 'signin');
    root.innerHTML = `<main class="auth-screen"><section class="auth-story"><a class="brand" href="#"><img class="brand-logo" src="brand/nellio-logo-white.svg" alt="Nellio"></a><div class="auth-story-main"><div class="eyebrow">${t('A calmer way to hire')}</div><h1>${t('Hiring made organized')}</h1><p>${t('Build application flows, share role links and review every candidate in one place.')}</p><div class="auth-feature-list"><div class="auth-feature"><span><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="9" r="2"/><path d="M6 7v10M18 11c0 4-6 3-12 6"/></svg></span>${t('Branching flows that adapt to every answer')}</div><div class="auth-feature"><span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg></span>${t('One public link per role, ready to share')}</div><div class="auth-feature"><span><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="10" rx="1.5"/><rect x="17" y="4" width="4" height="13" rx="1.5"/></svg></span>${t('A shared board to review candidates with your team')}</div></div></div></section><section class="auth-card-wrap">${themeButtonHtml()}<div class="auth-card"><div class="eyebrow">${eyebrow}</div><h2>${heading}</h2><p class="auth-card-intro">${intro}</p>${isInvite ? `<div class="auth-success" role="status">${t('This link is valid for the invited email address. It expires in 7 days and can be revoked by a team manager.')}</div>` : `<div class="auth-tabs"><button class="auth-tab ${state.mode === 'signup' ? 'active' : ''}" data-mode="signup" type="button">${t('Create account')}</button><button class="auth-tab ${state.mode === 'signin' ? 'active' : ''}" data-mode="signin" type="button">${t('Sign in')}</button></div>`}${successMessage ? `<div class="auth-success" role="status">${esc(successMessage)}</div>` : ''}<div class="auth-error ${errorMessage ? 'show' : ''}" role="alert">${errorMessage ? esc(errorMessage) : ''}</div>${googleBlockHtml()}<form id="auth-form">${state.mode === 'signup' && !isInvite ? `<div class="field-group"><label for="auth-workspace">${t('Company / workspace name')}</label><input id="auth-workspace" class="text-input" name="workspaceName" autocomplete="organization" placeholder="${t('e.g. Northstar Studio')}" value="${esc(state.workspaceName)}" required maxlength="120"></div>` : ''}${state.mode === 'signup' ? `<div class="field-row"><div class="field-group"><label for="auth-first-name">${t('First name')}</label><input id="auth-first-name" class="text-input" name="firstName" autocomplete="given-name" value="${esc(state.firstName)}" required maxlength="60"></div><div class="field-group"><label for="auth-last-name">${t('Last name')}</label><input id="auth-last-name" class="text-input" name="lastName" autocomplete="family-name" value="${esc(state.lastName)}" required maxlength="60"></div></div>` : ''}<div class="field-group"><label for="auth-email">${isInvite ? t('Invited email') : t('Work email')}${lastSignInMethod() === 'email' && oauthProvidersOn().length ? lastUsedTagHtml() : ''}</label><input id="auth-email" class="text-input" name="email" type="email" autocomplete="email" placeholder="${t('you@company.com')}" value="${esc(email)}" ${isInvite ? 'readonly' : ''} required></div><div class="field-group"><label for="auth-password">${t('Password')}</label><input id="auth-password" class="text-input" name="password" type="password" autocomplete="${state.mode === 'signup' ? 'new-password' : 'current-password'}" minlength="8" placeholder="${t('At least 8 characters')}" required></div><div class="auth-captcha" id="auth-captcha"></div><button class="btn btn-primary auth-submit" id="auth-submit" type="submit" ${busy ? 'disabled' : ''}>${submitLabel}${busy ? '' : ' →'}</button></form><p class="auth-legal">${legal}</p>${languagePickerHtml()}</div></section></main>${isInvite ? '' : howItWorksHtml()}`;
    if (isInvite) root.querySelector('.auth-success')?.insertAdjacentHTML('afterend', `<div class="auth-tabs"><button class="auth-tab ${state.mode === 'signup' ? 'active' : ''}" data-mode="signup" type="button">${t('New account')}</button><button class="auth-tab ${state.mode === 'signin' ? 'active' : ''}" data-mode="signin" type="button">${t('Already registered? Sign in')}</button></div>`);
    root.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => {
      if (busy || state.mode === button.dataset.mode) return;
      captureForm(); state.mode = button.dataset.mode; renderAuth();
    }));
    bindLanguagePicker(() => renderAuth(errorMessage, successMessage));
    if (isInvite) {
      root.querySelector('.auth-legal')?.insertAdjacentHTML('afterend', `<button class="btn btn-quiet auth-submit" id="continue-without-invite" type="button">${t('Continue without this invitation')}</button>`);
      root.querySelector('#continue-without-invite')?.addEventListener('click', async () => {
        clearInviteUrl(); invitePreview = null; state.mode = 'signup'; state.password = '';
        const context = await window.PathwayBackend.bootstrap();
        if (context.session) onAuthenticated(context);
        else renderAuth();
      });
    }
    root.querySelector('#start-free')?.addEventListener('click', () => {
      if (busy) return;
      if (state.mode !== 'signup') { captureForm(); state.mode = 'signup'; renderAuth(); }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setTimeout(() => root.querySelector('#auth-workspace')?.focus({ preventScroll: true }), 350);
    });
    root.querySelector('#auth-form').addEventListener('submit', submitAuth);
    mountOAuthButtons();
    if (!isInvite && state.mode === 'signin') {
      const forgotPassword = document.createElement('button');
      forgotPassword.className = 'auth-forgot-link';
      forgotPassword.type = 'button';
      forgotPassword.textContent = t('Forgot your password?');
      root.querySelector('#auth-password')?.closest('.field-group')?.insertAdjacentElement('afterend', forgotPassword);
      forgotPassword.addEventListener('click', () => {
        captureForm(); state.password = '';
        renderPasswordResetRequest();
      });
    }
  }
  // ---- Continue with Google / Continue with Microsoft (plano-login-google.md D1 and section 4; plano-login-microsoft.md) ----
  // Our own buttons open the provider's sign-in in a small window (OpenID Connect, response_type=id_token, with a state and a
  // hashed nonce), so the window shows "nellio.app"; the provider sends the ID token to google-callback.html on our own address
  // (one return page for both), which hands it to this tab, and Supabase checks it with signInWithIdToken. One e-mail = one account:
  // Supabase links Google or Microsoft to an existing account with the same confirmed e-mail (D2), and the person is told once.
  // Microsoft: personal AND work or school accounts (M1), the "common" sign-in, no tenant limit (M5); the app registration sends
  // the xms_edov claim so Supabase knows the e-mail is verified.
  const OAUTH_PROVIDERS = {
    google: {
      name: 'Google',
      clientId: () => String(window.PATHWAY_GOOGLE_AUTH && window.PATHWAY_GOOGLE_AUTH.clientId || '').trim(),
      authUrl: (query) => { query.set('hl', I18N ? I18N.language : 'en'); return 'https://accounts.google.com/o/oauth2/v2/auth?' + query.toString(); }
    },
    microsoft: {
      name: 'Microsoft',
      clientId: () => String(window.PATHWAY_MICROSOFT_AUTH && window.PATHWAY_MICROSOFT_AUTH.clientId || '').trim(),
      authUrl: (query) => { query.set('response_mode', 'fragment'); query.set('ui_locales', I18N ? I18N.language : 'en'); return 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?' + query.toString(); }
    }
  };
  const providerName = provider => (OAUTH_PROVIDERS[provider] || OAUTH_PROVIDERS.google).name;
  function googleClientId() { return OAUTH_PROVIDERS.google.clientId(); }
  function microsoftClientId() { return OAUTH_PROVIDERS.microsoft.clientId(); }
  const oauthProvidersOn = () => Object.keys(OAUTH_PROVIDERS).filter(provider => OAUTH_PROVIDERS[provider].clientId());
  // The provider of the last button used, for the error texts of friendlyError.
  let lastOAuthProvider = 'google';
  // "Last used" tag on the Sign in screen (owner, 2026-12-10): this browser remembers only HOW the person signed in last
  // ('google', 'microsoft' or 'email'), never who; it stays in this browser and is never sent anywhere.
  const LAST_METHOD_KEY = 'nellio-last-sign-in-method';
  function rememberSignInMethod(method) { try { localStorage.setItem(LAST_METHOD_KEY, method); } catch (_) { /* storage blocked: no tag */ } }
  function lastSignInMethod() {
    if (state.mode !== 'signin') return '';
    try { const method = localStorage.getItem(LAST_METHOD_KEY); return method === 'google' || method === 'microsoft' || method === 'email' ? method : ''; } catch (_) { return ''; }
  }
  const lastUsedTagHtml = () => `<span class="ws-badge ws-badge-current auth-last-used">${t('Last used')}</span>`;
  const GOOGLE_ICON = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';
  // The Microsoft logo: four squares, as Microsoft's sign-in branding asks.
  const MICROSOFT_ICON = '<svg viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#F25022"/><rect x="11" y="1" width="9" height="9" fill="#7FBA00"/><rect x="1" y="11" width="9" height="9" fill="#00A4EF"/><rect x="11" y="11" width="9" height="9" fill="#FFB900"/></svg>';
  function googleBlockHtml() {
    const providers = oauthProvidersOn();
    if (!providers.length) return '';
    const last = lastSignInMethod();
    const buttons = [];
    if (googleClientId()) buttons.push(`<button class="auth-google-button" id="auth-google-button" type="button" data-oauth-provider="google">${last === 'google' ? lastUsedTagHtml() : ''}${GOOGLE_ICON}<span>${t('Continue with Google')}</span></button>`);
    if (microsoftClientId()) buttons.push(`<button class="auth-google-button" id="auth-microsoft-button" type="button" data-oauth-provider="microsoft">${last === 'microsoft' ? lastUsedTagHtml() : ''}${MICROSOFT_ICON}<span>${t('Continue with Microsoft')}</span></button>`);
    return `<div class="auth-google">${buttons.join('')}</div><div class="auth-divider"><span>${t('or')}</span></div>`;
  }
  const GOOGLE_REDIRECT_KEY = 'nellio-google-redirect';
  const GOOGLE_RESULT_KEY = 'nellio-google-result';
  let oauthPending = null;
  let oauthChannel = null;
  const randomHex = size => Array.from(crypto.getRandomValues(new Uint8Array(size))).map(byte => byte.toString(16).padStart(2, '0')).join('');
  async function sha256HexOf(text) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(bytes)).map(byte => byte.toString(16).padStart(2, '0')).join('');
  }
  // A new state and nonce, ready BEFORE the click (window.open must run inside the click with nothing awaited).
  async function newOAuthPending(extra = {}) {
    const nonce = randomHex(24);
    return { state: randomHex(16), nonce, hashed: await sha256HexOf(nonce), provider: '', ...extra };
  }
  // The e-mail inside the provider's ID token, read BEFORE signing in, so an invitation for another address creates nothing.
  function emailInIdToken(idToken) {
    try {
      const part = String(idToken).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const json = decodeURIComponent(Array.from(atob(part + '='.repeat((4 - part.length % 4) % 4))).map(ch => '%' + ch.charCodeAt(0).toString(16).padStart(2, '0')).join(''));
      return String(JSON.parse(json).email || '').trim().toLowerCase();
    } catch (_) { return ''; }
  }
  function oauthAuthUrl(pending) {
    const provider = OAUTH_PROVIDERS[pending.provider] || OAUTH_PROVIDERS.google;
    const query = new URLSearchParams({
      client_id: provider.clientId(),
      redirect_uri: new URL('google-callback.html', window.location.href).href.split(/[?#]/)[0],
      response_type: 'id_token',
      scope: 'openid email profile',
      nonce: pending.hashed,
      state: pending.state,
      prompt: 'select_account'
    });
    // Deleting an account (owner, 2026-12-10): the provider must ask for its password again, even with a session open in this browser.
    if (pending.reauth) { query.set('max_age', '0'); if (pending.provider === 'microsoft') query.set('prompt', 'login'); }
    const hint = pending.loginHint || (inviteToken && invitePreview ? invitePreview.invitedEmail : '');
    if (hint) query.set('login_hint', hint);
    return provider.authUrl(query);
  }
  function listenForOAuthResult() {
    if (oauthChannel !== null) return;
    const handle = data => { if (data && typeof data === 'object') void onOAuthResult(data); };
    try {
      oauthChannel = new BroadcastChannel('nellio-google-sign-in');
      oauthChannel.onmessage = event => handle(event.data);
    } catch (_) {
      oauthChannel = false;
      window.addEventListener('storage', event => {
        if (event.key !== GOOGLE_RESULT_KEY || !event.newValue) return;
        try { handle(JSON.parse(event.newValue)); } catch (_) { /* not ours */ }
      });
    }
  }
  async function mountOAuthButtons() {
    const buttons = Array.from(root.querySelectorAll('[data-oauth-provider]'));
    if (!buttons.length) return;
    listenForOAuthResult();
    buttons.forEach(button => button.addEventListener('click', () => startOAuthSignIn(button.dataset.oauthProvider)));
    if (oauthPending) return;
    buttons.forEach(button => { button.disabled = true; });
    oauthPending = await newOAuthPending();
    buttons.forEach(button => { if (button.isConnected) button.disabled = false; });
  }
  // Runs inside the click, with nothing awaited before window.open, so the browser does not block the window.
  function startOAuthSignIn(provider) {
    const pending = oauthPending;
    if (busy || !pending || !pending.hashed || !OAUTH_PROVIDERS[provider]) return;
    captureForm();
    pending.provider = provider; lastOAuthProvider = provider;
    const url = oauthAuthUrl(pending);
    const width = 480, height = 640;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
    let popup = null;
    try { popup = window.open(url, 'nellio-google', `popup=yes,width=${width},height=${height},left=${left},top=${top}`); } catch (_) { popup = null; }
    if (popup) return;
    try {
      sessionStorage.setItem(GOOGLE_REDIRECT_KEY, JSON.stringify({ state: pending.state, nonce: pending.nonce, provider }));
      if (inviteToken) sessionStorage.setItem(GOOGLE_INVITE_KEY, inviteToken);
    } catch (_) { /* storage blocked: the answer cannot be checked, so stay here */ return; }
    window.location.assign(url);
  }
  async function onOAuthResult(result) {
    const pending = oauthPending;
    if (!pending || !result.state || result.state !== pending.state || !pending.provider) return;
    oauthPending = null;
    if (pending.onResult) { pending.onResult(result, pending.nonce, pending.provider); return; }
    if (result.error || !result.idToken) {
      if (result.error && result.error !== 'access_denied') renderAuth(t('{provider} sign-in did not finish. Please try again.', { provider: providerName(pending.provider) }));
      else renderAuth();
      return;
    }
    await onOAuthCredential(pending.provider, result.idToken, pending.nonce);
  }
  // Back from the full-page fallback: google-callback.html left the answer in this tab, checked against the state kept before leaving.
  function takeOAuthRedirectResult() {
    try {
      const raw = sessionStorage.getItem(GOOGLE_RESULT_KEY), pendingRaw = sessionStorage.getItem(GOOGLE_REDIRECT_KEY);
      sessionStorage.removeItem(GOOGLE_RESULT_KEY); sessionStorage.removeItem(GOOGLE_REDIRECT_KEY);
      if (!raw || !pendingRaw) return null;
      const result = JSON.parse(raw), pending = JSON.parse(pendingRaw);
      const provider = OAUTH_PROVIDERS[pending && pending.provider] ? pending.provider : 'google';
      return result && pending && result.state && result.state === pending.state ? { idToken: String(result.idToken || ''), error: String(result.error || ''), nonce: String(pending.nonce || ''), provider } : null;
    } catch (_) { return null; }
  }
  async function onOAuthCredential(provider, idToken, rawNonce) {
    if (busy || !idToken || !rawNonce) return;
    captureForm();
    lastOAuthProvider = provider;
    const tokenEmail = emailInIdToken(idToken);
    // Some work or school Microsoft accounts do not share an e-mail; Nellio needs one (decision M4).
    if (provider === 'microsoft' && !tokenEmail) {
      renderAuth(t('Your Microsoft account did not share an email address. Sign in with your email and password, or with Google.'));
      return;
    }
    const invited = inviteToken && invitePreview ? String(invitePreview.invitedEmail || '').trim().toLowerCase() : '';
    if (invited && tokenEmail !== invited) {
      renderAuth(t('This invitation is for {email}. Continue with the {provider} account of that email.', { email: invitePreview.invitedEmail, provider: providerName(provider) }));
      return;
    }
    busy = true; renderAuth();
    try {
      const captchaToken = await window.PathwayCaptcha.requestToken(root.querySelector('#auth-captcha'));
      const { data, error } = await window.PathwayBackend.signInWithProvider(provider, idToken, rawNonce, captchaToken);
      if (error) throw error;
      noteProviderLinked(data && data.user, provider);
      rememberSignInMethod(provider);
      state.password = '';
      await finishAuthentication();
    } catch (error) {
      busy = false;
      renderAuth(friendlyError(error));
    }
  }
  // Google or Microsoft was just connected to an account that already existed: the app says so once (builder.js).
  const SUPABASE_PROVIDER = { google: 'google', microsoft: 'azure' };
  function noteProviderLinked(user, provider) {
    try {
      const identities = Array.isArray(user && user.identities) ? user.identities : [];
      const identity = identities.find(item => item.provider === SUPABASE_PROVIDER[provider]);
      if (!identity || identities.length < 2) return;
      const linkedAt = Date.parse(identity.created_at || '');
      const createdAt = Date.parse(user.created_at || '');
      if (!(Date.now() - linkedAt < 10 * 60 * 1000) || !(linkedAt - createdAt > 60 * 1000)) return;
      const seenKey = 'nellio-' + provider + '-linked-seen-' + user.id;
      if (localStorage.getItem(seenKey)) return;
      localStorage.setItem(seenKey, '1');
      sessionStorage.setItem(GOOGLE_LINKED_KEY, providerName(provider));
    } catch (_) { /* storage blocked: no notice */ }
  }
  function noteAnyProviderLinked(user) { Object.keys(OAUTH_PROVIDERS).forEach(provider => noteProviderLinked(user, provider)); }
  function renderInviteAcceptanceFailure(message) {
    root.innerHTML = `<main class="auth-screen"><section class="auth-story"><a class="brand" href="#"><img class="brand-logo" src="brand/nellio-logo-white.svg" alt="Nellio"></a><div class="auth-story-main"><div class="eyebrow">${t('Workspace invitation')}</div><h1>${t('Your account is ready.')}</h1><p>${t('Nellio couldn’t finish adding this account to the invited workspace automatically.')}</p></div></section><section class="auth-card-wrap">${themeButtonHtml()}<div class="auth-card"><div class="eyebrow">${t('Finish joining your team')}</div><h2>${t('We couldn’t join this workspace')}</h2><div class="auth-error show" role="alert">${esc(message)}</div><p class="auth-card-intro">${t('Try again. If the invitation expired, was revoked, or the workspace no longer has an active plan, ask its manager to send a new invitation.')}</p><button class="btn btn-primary auth-submit" id="retry-team-acceptance" type="button">${t('Try again')}</button><button class="btn btn-quiet auth-submit" id="team-acceptance-signout" type="button">${t('Sign out')}</button></div></section></main>`;
    root.querySelector('#retry-team-acceptance')?.addEventListener('click', () => window.location.reload());
    root.querySelector('#team-acceptance-signout')?.addEventListener('click', async () => {
      await window.PathwayBackend.signOut(); state = { mode: 'signup', workspaceName: '', firstName: '', lastName: '', email: '', password: '' }; clearInviteUrl(); renderAuth();
    });
  }
  function renderInvalidInvite(message) {
    root.innerHTML = `<main class="auth-screen"><section class="auth-story"><a class="brand" href="#"><img class="brand-logo" src="brand/nellio-logo-white.svg" alt="Nellio"></a><div class="auth-story-main"><div class="eyebrow">${t('Workspace invitation')}</div><h1>${t('This link needs attention.')}</h1><p>${t('Invitation links are single-use, expire after seven days, and can be revoked by a team manager.')}</p></div></section><section class="auth-card-wrap">${themeButtonHtml()}<div class="auth-card"><div class="eyebrow">${t('Invitation unavailable')}</div><h2>${t('We couldn’t verify this invitation')}</h2><div class="auth-error show" role="alert">${esc(message)}</div><p class="auth-card-intro">${t('Ask the team manager for a new link, or continue without this invitation.')}</p><button class="btn btn-primary auth-submit" id="continue-without-invite">${t('Continue to Nellio')}</button></div></section></main>`;
    root.querySelector('#continue-without-invite').addEventListener('click', async () => {
      clearInviteUrl(); invitePreview = null; state.mode = 'signup';
      try {
        const context = await window.PathwayBackend.bootstrap();
        if (context.session) onAuthenticated(context);
        else renderAuth();
      } catch (error) { renderAuth(friendlyError(error)); }
    });
  }
  function captureForm() {
    const form = root.querySelector('#auth-form'); if (!form) return;
    const data = new FormData(form);
    state.workspaceName = String(data.get('workspaceName') || state.workspaceName).trim();
    state.firstName = String(data.get('firstName') ?? state.firstName).trim();
    state.lastName = String(data.get('lastName') ?? state.lastName).trim();
    state.email = String(data.get('email') || state.email).trim();
    state.password = String(data.get('password') || '');
  }
  async function finishAuthentication() {
    let context = await window.PathwayBackend.bootstrap();
    if (!context.session) throw new Error(t('Please sign in again to continue.'));
    if (inviteToken) {
      // An account that already has workspaces simply joins one more; the invited workspace becomes the current one.
      const joinedInvite = await window.PathwayBackend.acceptTeamInvitation(inviteToken);
      clearInviteUrl();
      context = await window.PathwayBackend.bootstrap(joinedInvite.workspaceId);
    }
    context = await acceptPendingTeamIfNeeded(context);
    // No workspace is fine: the app shows its empty screen, with Settings and a button to create one.
    busy = false;
    onAuthenticated(context);
  }
  async function acceptPendingTeamIfNeeded(context) {
    if (context.user?.user_metadata?.pathway_team_invite_pending !== true) return context;
    const result = await window.PathwayBackend.acceptPendingTeamInvitation();
    clearInviteUrl();
    if (!result.accepted) return context;
    const joined = await window.PathwayBackend.bootstrap(result.workspaceId);
    if (!joined.workspace) throw new Error(t('Your invitation was accepted, but the workspace could not be loaded yet.'));
    return joined;
  }
  async function submitAuth(event) {
    event.preventDefault(); if (busy) return;
    captureForm();
    busy = true; renderAuth();
    try {
      if (state.mode === 'signup' && (!state.firstName || !state.lastName)) throw new Error(t('Enter your first and last name.'));
      // Security check (Cloudflare Turnstile): invisible unless Cloudflare wants a human check; Supabase refuses sign-up, sign-in and reset without it once its CAPTCHA protection is on.
      const captchaToken = await window.PathwayCaptcha.requestToken(root.querySelector('#auth-captcha'));
      if (state.mode === 'signup') {
        const { data, error } = await window.PathwayBackend.signUp(state.email, state.password, state.workspaceName, inviteToken, state.firstName, state.lastName, captchaToken);
        if (error) throw error;
        // Supabase answers "success" for an address that already has an account, with no identities and NO e-mail; tell the person instead of waiting for a mail that never comes (owner decision, 2026-12-03).
        if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) throw new Error('User already registered');
        if (!data.session) {
          busy = false; state.password = '';
          renderAuth('', inviteToken ? t('Check your email to confirm your account. After confirmation, Nellio will add you to the invited workspace automatically.') : t('Check your email for the confirmation link. Your private workspace will be ready once you confirm your account.'));
          return;
        }
      } else {
        const { error } = await window.PathwayBackend.signIn(state.email, state.password, captchaToken);
        if (error) throw error;
        rememberSignInMethod('email');
      }
      state.password = '';
      await finishAuthentication();
    } catch (error) {
      busy = false;
      renderAuth(friendlyError(error));
    }
  }
  function clearPasswordRecoveryUrl() {
    try {
      const url = new URL(window.location.href);
      ['type', 'code', 'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type', 'token_hash', 'password_recovery', 'error', 'error_description'].forEach(key => url.searchParams.delete(key));
      url.hash = '';
      window.history.replaceState({}, '', `${url.pathname}${url.search}`);
    } catch (_) { window.history.replaceState({}, '', window.location.pathname); }
  }
  function renderPasswordResetRequest(errorMessage = '', successMessage = '') {
    root.innerHTML = `<main class="auth-screen"><section class="auth-story"><a class="brand" href="#"><img class="brand-logo" src="brand/nellio-logo-white.svg" alt="Nellio"></a><div class="auth-story-main"><div class="eyebrow">${t('Account recovery')}</div><h1>${t('Get back on your path.')}</h1><p>${t('Reset your password securely using the email address connected to your Nellio account.')}</p></div></section><section class="auth-card-wrap">${themeButtonHtml()}<div class="auth-card"><div class="eyebrow">${t('Password recovery')}</div><h2>${t('Forgot your password?')}</h2><p class="auth-card-intro">${t('Enter your work email and we’ll send a link to choose a new password.')}</p>${successMessage ? `<div class="auth-success" role="status">${esc(successMessage)}</div>` : ''}<div class="auth-error ${errorMessage ? 'show' : ''}" role="alert">${errorMessage ? esc(errorMessage) : ''}</div><form id="password-reset-request-form"><div class="field-group"><label for="password-reset-email">${t('Work email')}</label><input id="password-reset-email" class="text-input" name="email" type="email" autocomplete="email" value="${esc(state.email)}" required></div><div class="auth-captcha" id="auth-captcha"></div><button class="btn btn-primary auth-submit" type="submit" ${busy ? 'disabled' : ''}>${busy ? t('Sending link…') : t('Send reset link') + ' →'}</button></form><button class="btn btn-quiet auth-submit" id="password-reset-back" type="button">${t('Back to sign in')}</button><p class="auth-legal">${t('For your privacy, this page gives the same confirmation whether or not an account uses that email.')}</p></div></section></main>`;
    root.querySelector('#password-reset-request-form')?.addEventListener('submit', submitPasswordResetRequest);
    root.querySelector('#password-reset-back')?.addEventListener('click', () => {
      state.email = String(root.querySelector('#password-reset-email')?.value || state.email).trim();
      state.mode = 'signin'; state.password = ''; renderAuth();
    });
  }
  async function submitPasswordResetRequest(event) {
    event.preventDefault(); if (busy) return;
    state.email = String(new FormData(event.currentTarget).get('email') || '').trim();
    state.password = ''; busy = true; renderPasswordResetRequest();
    try {
      const captchaToken = await window.PathwayCaptcha.requestToken(root.querySelector('#auth-captcha'));
      await window.PathwayBackend.sendPasswordReset(state.email, captchaToken);
      busy = false;
      renderPasswordResetRequest('', t('If an account exists for this email, a password reset link is on its way. Check your inbox and spam folder.'));
    } catch (error) { busy = false; renderPasswordResetRequest(friendlyError(error)); }
  }
  function renderPasswordUpdate(errorMessage = '') {
    const intro = state.email ? t('Set a new password for {email}.', { email: esc(state.email) }) : t('Set a new password for your Nellio account.');
    root.innerHTML = `<main class="auth-screen"><section class="auth-story"><a class="brand" href="#"><img class="brand-logo" src="brand/nellio-logo-white.svg" alt="Nellio"></a><div class="auth-story-main"><div class="eyebrow">${t('Account recovery')}</div><h1>${t('A fresh start.')}</h1><p>${t('Choose a strong new password to secure your Nellio account.')}</p></div></section><section class="auth-card-wrap">${themeButtonHtml()}<div class="auth-card"><div class="eyebrow">${t('Password recovery')}</div><h2>${t('Choose a new password')}</h2><p class="auth-card-intro">${intro} ${t('Use at least 8 characters.')}</p><div class="auth-error ${errorMessage ? 'show' : ''}" role="alert">${errorMessage ? esc(errorMessage) : ''}</div><form id="password-update-form"><div class="field-group"><label for="new-password">${t('New password')}</label><input id="new-password" class="text-input" name="password" type="password" autocomplete="new-password" minlength="8" required></div><div class="field-group"><label for="confirm-new-password">${t('Confirm new password')}</label><input id="confirm-new-password" class="text-input" name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required></div><button class="btn btn-primary auth-submit" type="submit" ${busy ? 'disabled' : ''}>${busy ? t('Updating password…') : t('Update password') + ' →'}</button></form><button class="btn btn-quiet auth-submit" id="password-update-back" type="button" ${busy ? 'disabled' : ''}>${t('Back to sign in')}</button></div></section></main>`;
    root.querySelector('#password-update-form')?.addEventListener('submit', submitPasswordUpdate);
    root.querySelector('#password-update-back')?.addEventListener('click', leavePasswordRecovery);
  }
  async function leavePasswordRecovery() {
    try { await window.PathwayBackend.signOutLocal(); } catch (_) { /* The local recovery session can expire independently. */ }
    clearPasswordRecoveryUrl(); state.mode = 'signin'; state.password = ''; renderAuth();
  }
  async function submitPasswordUpdate(event) {
    event.preventDefault(); if (busy) return;
    const values = new FormData(event.currentTarget);
    const password = String(values.get('password') || '');
    const confirmation = String(values.get('confirmPassword') || '');
    if (password !== confirmation) { renderPasswordUpdate(t('The passwords do not match.')); return; }
    busy = true; renderPasswordUpdate();
    try {
      await window.PathwayBackend.updatePassword(password);
      try { await window.PathwayBackend.signOutLocal(); } catch (_) { /* Password has already been updated; continue to sign-in. */ }
      clearPasswordRecoveryUrl(); busy = false; state.mode = 'signin'; state.password = '';
      renderAuth('', t('Your password has been updated. Sign in with your new password.'));
    } catch (error) { busy = false; renderPasswordUpdate(friendlyError(error)); }
  }
  const UNAVAILABLE_MESSAGE = 'A momentary instability occurred. Please try again in a few seconds.';
  // The settings file or the Supabase library did not load (see backend.js): a plain message and a way to try again.
  function renderUnavailable() {
    root.innerHTML = '<main class="loading-screen"><div class="loading-card is-error" role="alert"><span>' + t(UNAVAILABLE_MESSAGE) + '</span><button class="btn btn-primary" id="retry-load" type="button">' + t('Try again') + '</button></div></main>';
    root.querySelector('#retry-load').addEventListener('click', () => window.location.reload());
  }
  async function start(callback) {
    if (!window.PathwayBackend) { renderUnavailable(); return; }
    onAuthenticated = callback; inviteToken = getInviteToken(); showLoading();
    try {
      if (inviteToken) {
        invitePreview = await window.PathwayBackend.previewTeamInvitation(inviteToken);
        state.email = invitePreview.invitedEmail || '';
      }
      const context = await window.PathwayBackend.bootstrap();
      const passwordRecoveryState = window.PathwayBackend.consumePasswordRecovery();
      if (passwordRecoveryState) {
        if (passwordRecoveryState === 'recovery' && context.session) {
          state.mode = 'signin'; state.email = context.user?.email || ''; state.password = '';
          renderPasswordUpdate();
        } else {
          clearPasswordRecoveryUrl(); state.mode = 'signin';
          renderAuth(t('This password reset link is invalid or expired. Request a new one.'));
        }
        return;
      }
      if (context.session) {
        noteAnyProviderLinked(context.user);
        if (inviteToken) {
          try {
            const joinedInvite = await window.PathwayBackend.acceptTeamInvitation(inviteToken);
            clearInviteUrl();
            onAuthenticated(await window.PathwayBackend.bootstrap(joinedInvite.workspaceId));
            return;
          } catch (error) {
            renderAuth(friendlyError(error));
            return;
          }
        }
        if (!context.workspace && context.user?.user_metadata?.pathway_team_invite_pending === true) {
          state.email = context.user?.email || '';
          try { onAuthenticated(await acceptPendingTeamIfNeeded(context)); }
          catch (error) { renderInviteAcceptanceFailure(friendlyError(error)); }
          return;
        }
        onAuthenticated(context); return;
      }
      const oauthReturn = takeOAuthRedirectResult();
      renderAuth(oauthReturn && oauthReturn.error && oauthReturn.error !== 'access_denied' ? t('{provider} sign-in did not finish. Please try again.', { provider: providerName(oauthReturn.provider) }) : '');
      if (oauthReturn && oauthReturn.idToken) await onOAuthCredential(oauthReturn.provider, oauthReturn.idToken, oauthReturn.nonce);
    } catch (error) {
      if (inviteToken && !invitePreview) renderInvalidInvite(friendlyError(error));
      else renderAuth(friendlyError(error));
    }
  }
  function showAccountDeletionConfirmation(options = {}) {
    if (!modalRoot) return;
    const ownedNames = Array.isArray(options.ownedWorkspaceNames) ? options.ownedWorkspaceNames.map(String) : (options.isOwner && options.workspaceName ? [String(options.workspaceName)] : []);
    const isOwner = ownedNames.length > 0;
    const workspaceName = ownedNames.length === 1 ? ownedNames[0] : (ownedNames.length ? '' : String(options.workspaceName || ''));
    const email = String(options.email || state.email || '');
    const name = workspaceName ? esc(workspaceName) : '';
    const title = ownedNames.length > 1 ? t('Delete your account and {count} workspaces?', { count: ownedNames.length })
      : isOwner ? (name ? t('Delete your account and {workspace}?', { workspace: name }) : t('Delete your account and workspace?'))
      : t('Permanently delete your account?');
    const ownedList = ownedNames.length > 1 ? ownedNames.map(owned => esc(owned)).join(', ') : '';
    const explanation = ownedNames.length > 1
      ? t('This permanently deletes your Nellio account and every workspace you own ({list}), including their job flows, public job pages, candidate applications, private resumes, invitations, and all member access. The subscription of each of these workspaces will be canceled immediately; unused paid time is not automatically refunded. Workspaces where you are only a member stay with their owners and teams. This action is irreversible.', { list: ownedList })
      : isOwner
      ? t('This permanently deletes your Nellio account and workspace {workspace}, including job flows, public job pages, candidate applications, private resumes, invitations, and all member access. Any subscription attached to the workspace will be canceled immediately; unused paid time is not automatically refunded. This action is irreversible.', { workspace: name })
      : workspaceName
        ? t('This permanently deletes your Nellio account and removes your access and membership from {workspace}. The workspace, job flows, candidate applications, private resumes, and subscription remain for the owner and team. Any pending invitations you sent will be revoked. This action is irreversible.', { workspace: name })
        : t('This permanently deletes your Nellio account. There is no workspace attached to this account right now. Any pending invitations you sent will be revoked. This action is irreversible.');
    modalRoot.innerHTML = `<div class="modal-backdrop account-delete-backdrop" role="presentation"><section class="modal account-delete-modal" role="dialog" aria-modal="true" aria-labelledby="account-delete-title"><div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Delete account')}</div><h2 id="account-delete-title">${title}</h2><p>${explanation}</p>${email ? `<p class="account-delete-email">${t('Account: {email}', { email: `<strong>${esc(email)}</strong>` })}</p>` : ''}</div><button class="modal-x" data-account-delete-close type="button" aria-label="${t('Close')}">×</button></div><div class="account-delete-warning"><strong id="account-delete-how">${t('Confirm with your current password.')}</strong></div><form id="account-delete-form"><div class="field-group" id="account-delete-password-group"><label for="account-delete-password">${t('Current password')}</label><input class="text-input" id="account-delete-password" name="password" type="password" autocomplete="current-password" maxlength="1024" required></div><div class="auth-captcha" id="account-delete-captcha"></div><p class="account-delete-error" id="account-delete-error" role="alert" hidden></p><div class="modal-actions"><button class="btn" data-account-delete-close type="button">${t('Keep my account')}</button><button class="btn btn-danger" id="confirm-delete-account" type="submit" disabled>${t('Delete account permanently')}</button><button class="btn btn-danger" id="confirm-delete-account-alt" type="button" hidden></button></div></form></section></div>`;
    let submitting = false;
    let escapeHandler = null;
    const previousFocus = document.activeElement;
    const cleanupEscapeHandler = () => { if (escapeHandler) document.removeEventListener('keydown', escapeHandler); escapeHandler = null; };
    const close = () => {
      if (submitting) return;
      cleanupEscapeHandler(); modalRoot.innerHTML = '';
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
    escapeHandler = event => { if (event.key === 'Escape') close(); };
    document.addEventListener('keydown', escapeHandler);
    const backdrop = modalRoot.querySelector('.account-delete-backdrop');
    backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
    modalRoot.querySelectorAll('[data-account-delete-close]').forEach(button => button.addEventListener('click', close));
    const form = modalRoot.querySelector('#account-delete-form');
    const passwordInput = modalRoot.querySelector('#account-delete-password');
    const confirmButton = modalRoot.querySelector('#confirm-delete-account');
    const errorBox = modalRoot.querySelector('#account-delete-error');
    const how = modalRoot.querySelector('#account-delete-how');
    const passwordGroup = modalRoot.querySelector('#account-delete-password-group');
    const captchaBox = modalRoot.querySelector('#account-delete-captcha');
    // An account with no password (created with Google or Microsoft) confirms with a new sign-in of that provider instead
    // (plano-login-google.md D7, plano-login-microsoft.md 4.5). The server accepts that only when the account really has no
    // password, is connected to that provider and the sign-in is at most 5 minutes old. With both connected, two buttons.
    let viaProviders = [];
    const altButton = modalRoot.querySelector('#confirm-delete-account-alt');
    const showError = message => { errorBox.textContent = message; errorBox.hidden = false; };
    const finishDeleted = () => {
      cleanupEscapeHandler(); modalRoot.innerHTML = '';
      state = { mode: 'signup', workspaceName: '', firstName: '', lastName: '', email: '', password: '' }; inviteToken = ''; invitePreview = null;
      renderAuth('', t('Your Nellio account has been permanently deleted.'));
      // The Settings page was scrolled down to the Delete account card: the sign-in screen starts at the top.
      window.scrollTo(0, 0);
    };
    const providerLabel = provider => t('Confirm with {provider} and delete', { provider: providerName(provider) });
    const resetButton = () => {
      submitting = false; passwordInput.disabled = false;
      confirmButton.textContent = viaProviders.length ? providerLabel(viaProviders[0]) : t('Delete account permanently');
      confirmButton.disabled = viaProviders.length ? !oauthPending : passwordInput.value.length === 0;
      altButton.disabled = !oauthPending;
    };
    const prepareConfirmation = async () => {
      confirmButton.disabled = true; altButton.disabled = true;
      oauthPending = await newOAuthPending({ loginHint: email, reauth: true, onResult: onProviderConfirmation });
      if (confirmButton.isConnected && !submitting) { confirmButton.disabled = false; altButton.disabled = false; }
    };
    async function onProviderConfirmation(result, nonce, provider) {
      if (!confirmButton.isConnected) return;
      if (result.error || !result.idToken) {
        if (result.error && result.error !== 'access_denied') showError(t('{provider} sign-in did not finish. Please try again.', { provider: providerName(provider) }));
        void prepareConfirmation(); return;
      }
      // Checked BEFORE signing in: another account of the provider would sign this browser into a different Nellio account.
      if (email && emailInIdToken(result.idToken) !== email.trim().toLowerCase()) {
        showError(t('Choose the {provider} account of {email}.', { provider: providerName(provider), email }));
        void prepareConfirmation(); return;
      }
      submitting = true; confirmButton.disabled = true; altButton.disabled = true; confirmButton.textContent = t('Deleting account…'); errorBox.hidden = true;
      try {
        lastOAuthProvider = provider;
        const captchaToken = await window.PathwayCaptcha.requestToken(captchaBox);
        const { error } = await window.PathwayBackend.signInWithProvider(provider, result.idToken, nonce, captchaToken);
        if (error) throw new Error(friendlyError(error));
        const deletion = await window.PathwayBackend.deleteAccount('', '', provider, result.idToken);
        if (!deletion.deleted) throw new Error(t('The account deletion was not confirmed.'));
        finishDeleted();
      } catch (error) {
        resetButton();
        showError(t(String(error && error.message || 'Your account could not be deleted.')));
        void prepareConfirmation();
      }
    }
    // Opened inside the click, with nothing awaited before it, so the browser does not block the window.
    const openProviderConfirmation = provider => {
      const pending = oauthPending;
      if (submitting || !pending || !pending.onResult) return;
      errorBox.hidden = true;
      pending.provider = provider;
      listenForOAuthResult();
      let popup = null;
      try { popup = window.open(oauthAuthUrl(pending), 'nellio-google', 'popup=yes,width=480,height=640'); } catch (_) { popup = null; }
      if (!popup) showError(t('Your browser blocked the {provider} window. Allow pop-ups for this site and try again.', { provider: providerName(provider) }));
    };
    altButton.addEventListener('click', () => { if (viaProviders[1]) openProviderConfirmation(viaProviders[1]); });
    passwordInput.addEventListener('input', () => { confirmButton.disabled = passwordInput.value.length === 0 || submitting; errorBox.hidden = true; errorBox.textContent = ''; });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (viaProviders.length) { openProviderConfirmation(viaProviders[0]); return; }
      if (submitting || !passwordInput.value) return;
      submitting = true; passwordInput.disabled = true; confirmButton.disabled = true; confirmButton.textContent = t('Deleting account…'); errorBox.hidden = true;
      try {
        const captchaToken = await window.PathwayCaptcha.requestToken(captchaBox);
        const result = await window.PathwayBackend.deleteAccount(passwordInput.value, captchaToken);
        if (!result.deleted) throw new Error(t('The account deletion was not confirmed.'));
        finishDeleted();
      } catch (error) {
        resetButton();
        showError(t(String(error && error.message || 'Your account could not be deleted.')));
        passwordInput.focus();
      }
    });
    passwordInput.focus();
    if (oauthProvidersOn().length) {
      void window.PathwayBackend.getMySignInMethods().then(methods => {
        if (!form.isConnected || submitting || !methods || methods.hasPassword) return;
        viaProviders = [];
        if (methods.hasGoogle && googleClientId()) viaProviders.push('google');
        if (methods.hasMicrosoft && microsoftClientId()) viaProviders.push('microsoft');
        if (!viaProviders.length) return;
        passwordGroup.hidden = true; passwordInput.required = false;
        how.textContent = viaProviders.length > 1
          ? t('Your account has no password. Confirm with the Google or Microsoft account you use to sign in.')
          : t('Your account has no password. Confirm with the {provider} account you use to sign in.', { provider: providerName(viaProviders[0]) });
        how.textContent += ' ' + t('For your safety, you will be asked for the password of that account again.');
        confirmButton.textContent = providerLabel(viaProviders[0]);
        if (viaProviders[1]) { altButton.textContent = providerLabel(viaProviders[1]); altButton.hidden = false; }
        void prepareConfirmation();
      }).catch(() => { /* keeps the password way */ });
    }
  }
  // Settings → "Sign-in and security" (plano-login-google.md, 5.4). With a password: current + new + confirm (CAPTCHA), and the other
  // devices are signed out. Without one (account created with Google): "Send code" first, a code goes to the e-mail (its length is a
  // Supabase setting: 6 to 10 digits), then code + new + confirm.
  function showPasswordDialog(options = {}) {
    if (!modalRoot) return;
    const hasPassword = Boolean(options.hasPassword);
    const email = String(options.email || '');
    const title = hasPassword ? t('Change password') : t('Create a password');
    const intro = hasPassword
      ? t('After the change, other devices signed in to this account are signed out.')
      : t('With a password you can also sign in with your email address. To confirm it is you, we will send a code to {email}.', { email: '<strong>' + esc(email) + '</strong>' });
    const newFields = `<div class="field-group"><label for="password-new">${t('New password')}</label><input class="text-input" id="password-new" type="password" autocomplete="new-password" minlength="8" maxlength="1024" placeholder="${t('At least 8 characters')}" required></div><div class="field-group"><label for="password-confirm">${t('Confirm new password')}</label><input class="text-input" id="password-confirm" type="password" autocomplete="new-password" minlength="8" maxlength="1024" required></div>`;
    const fields = hasPassword
      ? `<input type="email" autocomplete="username" value="${esc(email)}" hidden><div class="field-group"><label for="password-current">${t('Current password')}</label><input class="text-input" id="password-current" type="password" autocomplete="current-password" maxlength="1024" required></div>${newFields}<div class="auth-captcha" id="password-captcha"></div>`
      : `<div class="password-send-row"><button class="btn" id="password-send-code" type="button">${t('Send code')}</button><p class="password-code-note" id="password-code-note" role="status" aria-live="polite"></p></div><div class="field-group"><label for="password-code">${t('Code from the email')}</label><input class="text-input" id="password-code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" pattern="[0-9]{6,10}" required disabled></div>${newFields}`;
    modalRoot.innerHTML = `<div class="modal-backdrop password-backdrop" role="presentation"><section class="modal password-modal" role="dialog" aria-modal="true" aria-labelledby="password-title"><div class="modal-head"><div><div class="eyebrow" style="margin-bottom:8px">${t('Sign-in and security')}</div><h2 id="password-title">${title}</h2><p>${intro}</p></div><button class="modal-x" data-password-close type="button" aria-label="${t('Close')}">×</button></div><form id="password-form" novalidate>${fields}<p class="account-delete-error" id="password-error" role="alert" hidden></p><div class="modal-actions"><button class="btn" data-password-close type="button">${t('Cancel')}</button><button class="btn btn-primary" id="password-save" type="submit">${hasPassword ? t('Change password') : t('Create password')}</button></div></form></section></div>`;
    let busy = false;
    const previousFocus = document.activeElement;
    const escapeHandler = event => { if (event.key === 'Escape') close(); };
    function close() {
      if (busy) return;
      document.removeEventListener('keydown', escapeHandler); modalRoot.innerHTML = '';
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    }
    document.addEventListener('keydown', escapeHandler);
    const backdrop = modalRoot.querySelector('.password-backdrop');
    backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
    modalRoot.querySelectorAll('[data-password-close]').forEach(button => button.addEventListener('click', close));
    const form = modalRoot.querySelector('#password-form');
    const errorBox = modalRoot.querySelector('#password-error');
    const saveButton = modalRoot.querySelector('#password-save');
    const showError = message => { errorBox.textContent = message; errorBox.hidden = false; };
    form.addEventListener('input', () => { errorBox.hidden = true; errorBox.textContent = ''; });
    const codeInput = modalRoot.querySelector('#password-code');
    const sendButton = modalRoot.querySelector('#password-send-code');
    if (sendButton) {
      const note = modalRoot.querySelector('#password-code-note');
      sendButton.addEventListener('click', async () => {
        if (sendButton.disabled) return;
        sendButton.disabled = true; sendButton.textContent = t('Sending…'); errorBox.hidden = true;
        try {
          await window.PathwayBackend.sendPasswordCode();
          note.textContent = t('Code sent to {email}. It may take a minute to arrive.', { email });
          codeInput.disabled = false; codeInput.focus();
          sendButton.textContent = t('Send a new code');
          setTimeout(() => { if (sendButton.isConnected) sendButton.disabled = false; }, 60000);
        } catch (error) {
          sendButton.disabled = false; sendButton.textContent = t('Send code');
          showError(friendlyError(error));
        }
      });
    }
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy) return;
      const next = modalRoot.querySelector('#password-new').value;
      const confirmValue = modalRoot.querySelector('#password-confirm').value;
      if (!hasPassword && codeInput.disabled) { showError(t('First ask for the code: click “Send code”.')); return; }
      if (!hasPassword && !/^\d{6,10}$/.test(codeInput.value.replace(/\s+/g, ''))) { showError(t('Enter the code we sent to your email.')); codeInput.focus(); return; }
      if (hasPassword && !modalRoot.querySelector('#password-current').value) { showError(t('Enter your current password.')); return; }
      if (next.length < 8) { showError(t('Choose a password with at least 8 characters.')); return; }
      if (next !== confirmValue) { showError(t('The two new passwords do not match.')); return; }
      busy = true; saveButton.disabled = true; saveButton.textContent = t('Saving…');
      try {
        if (hasPassword) {
          const captchaToken = await window.PathwayCaptcha.requestToken(modalRoot.querySelector('#password-captcha'));
          await window.PathwayBackend.changePassword(modalRoot.querySelector('#password-current').value, next, captchaToken);
        } else {
          await window.PathwayBackend.createPassword(codeInput.value, next);
        }
        busy = false; close();
        if (typeof options.onDone === 'function') options.onDone(hasPassword ? t('Password changed. Other devices were signed out.') : t('Password created. You can now also sign in with your email and password.'));
      } catch (error) {
        busy = false; saveButton.disabled = false; saveButton.textContent = hasPassword ? t('Change password') : t('Create password');
        showError(error && error.message ? error.message : t('Could not save the password. Please try again.'));
      }
    });
    (hasPassword ? modalRoot.querySelector('#password-current') : sendButton).focus();
  }
  // The session ended for inactivity (session-timeout.js): the sign-in tab, with the e-mail already filled in and a notice.
  function showSignIn(notice, email) {
    state = { mode: 'signin', workspaceName: '', firstName: '', lastName: '', email: String(email || ''), password: '' };
    renderAuth('', notice || '');
  }

  window.PathwayAuth = { start, renderAuth, showSignIn, showLoading, showAccountDeletionConfirmation, showPasswordDialog };
})();
