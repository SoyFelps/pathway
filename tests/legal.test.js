const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');

test('the sign-in screens no longer say "Early access"', () => {
  assert.equal(read('auth.js').includes('Early access'), false);
});

test('under the main button, people agree to the Terms of Use and Privacy Policy, with links to the legal page', () => {
  const auth = read('auth.js');
  assert.ok(auth.includes('<a href="legal.html#terms" target="_blank" rel="noopener">${t(\'Terms of Use\')}</a>') && auth.includes('<a href="legal.html#privacy" target="_blank" rel="noopener">${t(\'Privacy Policy\')}</a>'));
  assert.ok(auth.includes("t('By creating an account, you agree to our {terms} and {privacy}.', { terms, privacy })") && auth.includes("t('By signing in, you agree to our {terms} and {privacy}.', { terms, privacy })"));
  assert.ok(auth.includes("legalConsentHtml(state.mode === 'signup' ? 'signup' : 'signin')"), 'sign-up and sign-in each get their own wording');
  assert.ok(auth.includes("(state.mode === 'signup' ? ' ' + legalConsentHtml('signup') : '')"), 'people who sign up from an invitation also see it');
  assert.equal(auth.includes('One account creates one private workspace'), false, 'the old text is gone');
});

test('legal.html holds the Terms of Use, Privacy Policy, Data Processing Terms and the provider list', () => {
  const html = read('legal.html');
  for (const id of ['terms', 'privacy', 'processing', 'subprocessors']) assert.ok(html.includes(`<article id="${id}"`), `section ${id}`);
  assert.ok(html.includes('<title>Terms of Use and Privacy Policy · Nellio</title>'));
  assert.ok(html.includes('Version 2026-12-22-v17'));
});

test('the legal text covers the points that protect the company and the data subjects', () => {
  const html = read('legal.html');
  const required = [
    'Lei nº 13.709/2018', 'LGPD', 'GDPR', 'ANPD', 'controlador', 'operador',
    'LGPD art. 20', 'GDPR art. 22', 'Limitation of liability', 'Indemnification', 'AS IS', 'Governing law',
    'we do not use Customer Content or Candidate Data to train', 'standard contractual clauses', 'LGPD (art. 18)',
    'within 15 days', 'Children', 'Cookies and local storage', 'Supabase', 'Stripe', 'Resend', 'Cloudflare', 'GitHub',
  ];
  assert.deepEqual(required.filter(text => !html.includes(text)), []);
});

test('the published legal pages have no placeholders: the company details are filled in, and no secret or key is on the page', () => {
  for (const file of ['legal.html', 'legal-pt.html', 'legal-es.html']) {
    const html = read(file);
    assert.equal(/legal-todo|[(LAWYER|ADVOGADO|ABOGADO)|[[A-Z ]{6,}]/.test(html), false, `${file}: no placeholder or lawyer note on the page (they live in beforegolive.md)`);
    assert.ok(html.includes('CNPJ 51.492.884/0001-80') && html.includes('Felipe Grossi Parreiras (OAB/MG 199.259)'), `${file}: company`);
    const [contact, privacy] = file === 'legal-pt.html' ? ['contato', 'privacidade'] : ['contact', 'privacy'];
    assert.ok(html.includes(`<a href="mailto:${contact}@nellio.app">${contact}@nellio.app</a>`), `${file}: contact e-mail`);
    assert.ok(html.includes(`<a href="mailto:${privacy}@nellio.app">${privacy}@nellio.app</a>`), `${file}: privacy e-mail`);
    assert.equal(html.includes('gmail.com'), false, `${file}: no personal Gmail address`);
    assert.equal(/sk_(live|test)_|whsec_|sb_publishable_|service_role|0x4AAAA/.test(html), false, file);
  }
});

const LEGAL_PAGES = [
  { file: 'legal.html', lang: 'en', version: 'Version 2026-12-22-v17' },
  { file: 'legal-pt.html', lang: 'pt-BR', version: 'Versão 2026-12-22-v17' },
  { file: 'legal-es.html', lang: 'es', version: 'Versión 2026-12-22-v17' },
];
const count = (html, re) => (html.match(re) || []).length;

test('the legal page uses the shared stylesheet; only the English page has a script, the small language redirect', () => {
  for (const { file } of LEGAL_PAGES) {
    const html = read(file);
    assert.ok(html.includes('<link rel="stylesheet" href="styles.css?v=mw3-20261222e">'), file);
    assert.equal(/<script[^>]+src=/i.test(html), false, `${file}: no external script`);
  }
  assert.equal(count(read('legal.html'), /<script/g), 1, 'one inline script on the English page');
  assert.equal(/<script/i.test(read('legal-pt.html')) || /<script/i.test(read('legal-es.html')), false);
  const redirect = read('legal.html').match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.ok(redirect.includes("/[?&]lang=/.test(location.search)"), 'an explicit ?lang= keeps the English page');
  assert.ok(redirect.includes("localStorage.getItem('pathway_ui_language')"), 'the language chosen in the app wins');
  assert.ok(redirect.includes("'legal-pt.html'") && redirect.includes("'legal-es.html'") && redirect.includes('location.replace(target + location.hash)'));
  assert.ok(read('i18n.js').includes("const STORAGE_KEY = 'pathway_ui_language';"), 'the key the redirect reads is the one the app writes');
});

test('the legal page exists in English, Portuguese and Spanish, with the same structure and version', () => {
  const en = read('legal.html');
  for (const { file, lang, version } of LEGAL_PAGES) {
    const html = read(file);
    assert.ok(html.startsWith(`<!doctype html>\n<html lang="${lang}">`), `${file}: lang`);
    assert.ok(html.includes(version), `${file}: version line`);
    for (const id of ['terms', 'privacy', 'processing', 'subprocessors']) assert.ok(html.includes(`<article id="${id}"`), `${file}: section ${id}`);
    for (const re of [/<h3>/g, /<li>/g, /<tr>/g, /<mark class="legal-todo">/g, /<a href="#/g]) assert.equal(count(html, re), count(en, re), `${file}: same number of ${re}`);
    for (const provider of ['Supabase', 'Stripe', 'Resend', 'Cloudflare', 'GitHub', 'Gemini', 'GeoNames', 'LGPD']) assert.ok(html.includes(provider), `${file}: ${provider}`);
    assert.equal(/Witcher|Pathway/.test(html), false, `${file}: only the public name Nellio`);
  }
});

test('every legal page has the language links, marking its own language', () => {
  for (const { file, lang } of LEGAL_PAGES) {
    const html = read(file);
    const nav = html.match(/<nav class="legal-langs"[^>]*>([\s\S]*?)<\/nav>/)?.[1] || '';
    assert.ok(nav.includes('href="legal.html?lang=en"') && nav.includes('href="legal-pt.html"') && nav.includes('href="legal-es.html"'), file);
    assert.equal(count(nav, /aria-current="page"/g), 1, file);
    assert.ok(new RegExp(`lang="${lang}" hreflang="${lang}" aria-current="page"`).test(nav), `${file}: its own language is current`);
  }
  assert.ok(read('styles.css').includes('.legal-langs a[aria-current="page"]'));
});

test('the legal text covers the AI features, assessments, meetings and Google', () => {
  const html = read('legal.html');
  const required = [
    'AI Features and Assessments support your team; they do not decide', 'Resume analysis', 'AI interview', 'The audio is not stored',
    'every AI interview is deleted one year after it was created', 'each piece of audio is deleted right after it is transcribed',
    'Culture fit test', 'Behavioral profile test', 'for 6 months', 'Pay as you go', 'AI credits', 'sign in with Google', 'Google (Gemini API)',
    'An idle session is signed out',
  ];
  assert.deepEqual(required.filter(text => !html.includes(text)), []);
});

test('the three legal pages explain the Workflow rules and the optional rejection e-mail', () => {
  const required = {
    'legal.html': ['<strong>Workflows.</strong>', '<strong>Rejection e-mail.</strong>', 'because of an AI Feature or an Assessment', '24 hours after a Candidate enters “Failed”', 'the record of moves made by rules', 'the rules the Customer creates'],
    'legal-pt.html': ['<strong>Workflows.</strong>', '<strong>E-mail de recusa.</strong>', 'por causa de um Recurso de IA ou de uma Avaliação', '24 horas depois de o Candidato entrar em “Reprovados”', 'o registro dos movimentos feitos por regras', 'as regras que o Cliente cria'],
    'legal-es.html': ['<strong>Workflows.</strong>', '<strong>Correo de rechazo.</strong>', 'por una Función de IA o una Evaluación', '24 horas después de que el Candidato entra en “Rechazados”', 'el registro de los movimientos hechos por reglas', 'las reglas que el Cliente crea'],
  };
  const outdated = /never moves, rejects|nunca move, reprova|nunca mueve, rechaza|não envia mensagens automáticas|no envía mensajes automáticos/;
  for (const [file, texts] of Object.entries(required)) {
    const html = read(file);
    assert.deepEqual(texts.filter(text => !html.includes(text)), [], file);
    assert.equal(outdated.test(html), false, `${file}: no outdated promise`);
  }
});
