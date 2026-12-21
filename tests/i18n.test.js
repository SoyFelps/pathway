const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const LOCALES = ['pt-BR', 'es'];

// Loads the dictionaries and i18n.js in a small fake browser.
function loadI18n({ languages = ['en-US'], stored = null } = {}) {
  const storage = new Map(stored ? [['pathway_ui_language', stored]] : []);
  const window = {
    localStorage: { getItem: key => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key) }
  };
  const document = { documentElement: { lang: 'en' } };
  const context = vm.createContext({ window, document, navigator: { languages, language: languages[0] }, Intl });
  for (const file of ['locales/pt-BR.js', 'locales/es.js', 'i18n.js']) vm.runInContext(read(file), context, { filename: file });
  return { i18n: window.PathwayI18n, locales: window.PathwayLocales, storage, document };
}

// Every t('…') / tn('…', '…', n) key written in the code that is already translated.
const TRANSLATED_FILES = ['builder.js', 'candidate.js', 'geo.js', 'auth.js', 'backend.js', 'pathway.js', 'interview.js', 'meeting.js', 'culture.js', 'culture-funnel.js', 'behavior.js', 'behavior-profile.js', 'careers.js'];
// Where a dictionary key may come from: t() calls, but also English texts passed to t() as values (field labels, list options,
// server messages shown through t(error.message)). A key that appears in none of these files is an old, unused translation.
const SERVER_FILES = ['applications/index.ts', 'billing/index.ts', 'account-restore/index.ts', 'team/index.ts', 'delete-account/index.ts', 'ai-interview/index.ts', 'ai-interview/logic.ts', 'ai-questions/index.ts', 'interviews/index.ts', 'interviews/logic.ts', 'meetings/index.ts', 'culture-test/index.ts', 'culture-test/logic.ts', 'behavior-test/index.ts', 'behavior-test/logic.ts'].map(file => 'supabase/functions/' + file);
const MIGRATION_FILES = fs.readdirSync(path.join(root, 'supabase/migrations')).filter(name => name.endsWith('.sql')).map(name => 'supabase/migrations/' + name);
const SOURCE_FILES = ['builder.js', 'candidate.js', 'geo.js', 'auth.js', 'pathway.js', 'backend.js', 'interview.js', 'culture.js', 'culture-funnel.js', 'culture-statements.js', 'behavior.js', 'behavior-profile.js', 'behavior-statements.js', 'apply.html', ...SERVER_FILES, ...MIGRATION_FILES];
// The messages the server and the database send (English); the browser translates them by their text (phase 4).
const SERVER_MESSAGES = require('./server-messages.js');
function keysUsed(source) {
  const keys = new Set();
  const literal = String.raw`'((?:[^'\\]|\\.)*)'`;
  for (const match of source.matchAll(new RegExp(String.raw`\bt\(\s*` + literal, 'g'))) keys.add(match[1].replace(/\\'/g, "'"));
  for (const match of source.matchAll(new RegExp(String.raw`\btn\(\s*` + literal + String.raw`\s*,\s*` + literal, 'g'))) keys.add(match[1].replace(/\\'/g, "'"));
  return keys;
}
const placeholders = text => [...String(text).matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();

test('the browser language is used until the person chooses one, and pt/es variants map to the supported codes', () => {
  assert.equal(loadI18n({ languages: ['pt-PT', 'en'] }).i18n.language, 'pt-BR');
  assert.equal(loadI18n({ languages: ['es-MX'] }).i18n.language, 'es');
  assert.equal(loadI18n({ languages: ['fr-FR', 'de'] }).i18n.language, 'en');
  const { i18n, document } = loadI18n({ languages: ['en-US'], stored: 'es' });
  assert.equal(i18n.language, 'es');
  assert.equal(document.documentElement.lang, 'es');
});

test('setPreference saves the choice for the sign-in screens and null goes back to the browser language', () => {
  const { i18n, storage, document } = loadI18n({ languages: ['es-AR'] });
  assert.equal(i18n.setPreference('pt-BR'), 'pt-BR');
  assert.equal(storage.get('pathway_ui_language'), 'pt-BR');
  assert.equal(document.documentElement.lang, 'pt-BR');
  assert.equal(i18n.preference, 'pt-BR');
  assert.equal(i18n.setPreference(null), 'es');
  assert.equal(storage.has('pathway_ui_language'), false);
  assert.equal(i18n.preference, null);
  assert.equal(i18n.setPreference('klingon'), 'es', 'an unknown code is treated as automatic');
});

test('t() translates, fills variables and falls back to English; tn() picks the plural form', () => {
  const { i18n } = loadI18n();
  assert.equal(i18n.t('Settings'), 'Settings');
  assert.equal(i18n.t('Rename {name}', { name: 'Acme' }), 'Rename Acme');
  i18n.setPreference('pt-BR');
  assert.equal(i18n.t('Settings'), 'Configurações');
  assert.equal(i18n.t('Rename {name}', { name: 'Acme' }), 'Renomear Acme');
  assert.equal(i18n.t('A text nobody translated yet'), 'A text nobody translated yet');
  const one = 'Your workspace is deleted with it, 30 days after the request. Until then you can restore both.';
  const other = 'Your {count} workspaces are deleted with it, 30 days after the request. Until then you can restore everything.';
  assert.match(i18n.tn(one, other, 1), /^O seu workspace é excluído junto/);
  assert.match(i18n.tn(one, other, 3), /Os seus 3 workspaces/);
  i18n.setPreference('en');
  assert.equal(i18n.tn(one, other, 1), one);
  assert.equal(i18n.tn(one, other, 2), other.replace('{count}', '2'));
});

test('dates and numbers follow the interface language', () => {
  const { i18n } = loadI18n();
  assert.equal(i18n.formatNumber(1234.5), '1,234.5');
  i18n.setPreference('pt-BR');
  assert.equal(i18n.formatNumber(1234.5), '1.234,5');
  assert.equal(i18n.formatDate('2026-11-05T12:00:00Z', { day: 'numeric', month: 'long', timeZone: 'UTC' }), '5 de novembro');
  assert.equal(i18n.formatDate('not a date'), '');
});

test('both dictionaries have the same keys, the same {variables} as the English key, and only safe characters', () => {
  const { locales } = loadI18n();
  const [pt, es] = LOCALES.map(code => locales[code]);
  assert.deepEqual(Object.keys(pt).sort(), Object.keys(es).sort(), 'pt-BR and es must translate the same texts');
  for (const code of LOCALES) {
    for (const [key, value] of Object.entries(locales[code])) {
      const forms = typeof value === 'string' ? [value] : Object.values(value);
      if (typeof value !== 'string') assert.ok(value.one && value.other, `${code}: plural "${key}" needs one and other`);
      for (const form of forms) {
        assert.equal(typeof form, 'string', `${code}: "${key}"`);
        assert.doesNotMatch(form, /[<>"`]/, `${code}: "${key}" must not contain < > " or \``);
        const expected = typeof value === 'string' ? placeholders(key) : null;
        if (expected) assert.deepEqual(placeholders(form), expected, `${code}: "${key}" must keep the same {variables}`);
      }
    }
  }
});

test('every text the translated screens send through t()/tn() exists in both dictionaries, and no translation is left unused', () => {
  const { locales } = loadI18n();
  const used = new Set();
  for (const file of TRANSLATED_FILES) for (const key of keysUsed(read(file))) used.add(key);
  assert.ok(used.size > 50, 'the scan finds the keys');
  const sources = SOURCE_FILES.map(read).join('\n');
  const appears = key => ["'", '"', '`'].some(quote => sources.includes(quote + key + quote));
  for (const code of LOCALES) {
    const missing = [...used].filter(key => !(key in locales[code]));
    assert.deepEqual(missing, [], `${code} is missing translations`);
    const unused = Object.keys(locales[code]).filter(key => !used.has(key) && !appears(key));
    assert.deepEqual(unused, [], `${code} has translations no code uses (old English text?)`);
  }
});

test('every message the server or the database can send has a translation, and the browser shows them through t()', () => {
  const { locales } = loadI18n();
  assert.ok(SERVER_MESSAGES.length > 200, 'the scan finds the messages');
  for (const code of LOCALES) {
    const missing = SERVER_MESSAGES.filter(text => !(text in locales[code]));
    assert.deepEqual(missing, [], `${code} is missing server messages (add them in the same change as the server text)`);
  }
  const backend = read('backend.js');
  assert.ok(backend.includes("new Error(payload.error ? t(payload.error) : t("), 'messages of the team, billing, account and AI functions');
  assert.ok(backend.includes('throw translatedError(error);'), 'database messages');
  assert.ok(backend.includes("throw new Error(translate ? t(message) : message);"), 'the applications function: only the recruiter\'s calls translate here');
  assert.ok(backend.includes('return await callApplications(form);'), 'the candidate page keeps the English text and translates it in the job\'s language');
  assert.ok(read('builder.js').includes('error.englishMessage || error.message'), 'code that checks a message reads the English one');
});

test('the auto-fail reason written by the server is translated on screen, never the question or the answer', () => {
  const builder = read('builder.js');
  const start = builder.indexOf('function autoFailReasonText(');
  const end = builder.indexOf('const REPORT_STEP_MIN_SAMPLE');
  const { i18n } = loadI18n({ languages: ['pt-BR'] });
  const translate = new Function('t', builder.slice(start, end) + '\nreturn autoFailReasonText;')(i18n.t);
  assert.equal(translate('Answered "No" to "Can you travel?"'), 'Respondeu “No” em “Can you travel?”');
  assert.equal(translate('Answered 2 to "Years of experience" (minimum 4)'), 'Respondeu 2 em “Years of experience” (mínimo 4)');
  assert.equal(translate('Answered 7000 to "Salary" (maximum 6000)'), 'Respondeu 7000 em “Salary” (máximo 6000)');
  assert.equal(translate('Selected "A", "B" for "Skills"; Answered "No" to "Q"'), 'Escolheu “A”, “B” em “Skills”; Respondeu “No” em “Q”');
  assert.equal(translate('Something new'), 'Something new', 'an unknown text is shown as it is');
  const server = read('supabase/functions/applications/index.ts');
  ['autoFailReasons.push(`Answered "${cleanName(answer, 80)}" to "${questionLabel}"`)', 'autoFailReasons.push(`Selected ${hits', 'to "${questionLabel}" (minimum ${current.autoFailBelow})`', 'Reached the "Not a match this time" result', 'autoFailReasons.join("; ")'].forEach(piece => assert.ok(server.includes(piece), 'the server still writes: ' + piece));
  assert.ok(builder.includes('esc(autoFailReasonText(autoFailReason))') && builder.includes('esc(autoFailReasonText(item.reason))'), 'candidate panel and Reports');
});

test('Stripe pages follow the interface language', () => {
  assert.ok(read('backend.js').includes("action: 'createPaymentMethodUpdateSession', locale: window.PathwayI18n ? window.PathwayI18n.language : 'en'"));
  const billing = read('supabase/functions/billing/index.ts');
  assert.ok(billing.includes('if (body && (body.locale === "en" || body.locale === "pt-BR" || body.locale === "es")) portalLocale = body.locale;'), 'only the three languages, Stripe chooses otherwise');
  assert.ok(billing.includes('locale: portalLocale,'));
});

test('the candidate page translates every field label, list option and candidate-facing server message', () => {
  const { locales } = loadI18n();
  const sandbox = { window: {}, document: {}, fetch() {}, Intl };
  vm.runInNewContext(read('pathway.js'), sandbox);
  vm.runInNewContext(read('geo.js'), sandbox);
  const C = sandbox.window.PathwayCore, G = sandbox.window.PathwayGeo;
  const texts = new Set([
    ...C.OPTIONAL_FIELDS.filter(field => field.type !== 'diversity').map(field => field.label),
    ...Object.values(C.FIELD_META).map(meta => meta.label),
    ...G.PRONOUNS, G.PRONOUN_OTHER,
    ...G.DIVERSITY_KEYS.flatMap(key => [G.DIVERSITY[key].label, ...G.DIVERSITY[key].options])
  ]);
  // Errors the applications function sends back to the candidate's page (internal errors are left out on purpose).
  const internal = new Set(['Invalid body', 'Application service is not configured.']);
  for (const match of read('supabase/functions/applications/index.ts').matchAll(/new Error\("([^"$]+)"\)/g)) if (!internal.has(match[1])) texts.add(match[1]);
  for (const code of LOCALES) {
    const missing = [...texts].filter(text => !(text in locales[code]));
    assert.deepEqual(missing, [], `${code} is missing candidate texts`);
  }
});

test('forLanguage gives a translator fixed to the job language without touching the person\'s choice', () => {
  const { i18n, storage } = loadI18n({ languages: ['en-US'] });
  const pt = i18n.forLanguage('pt');
  assert.equal(pt.language, 'pt-BR');
  assert.equal(pt.t('Apply for this role'), 'Candidatar-se a esta vaga');
  assert.equal(i18n.forLanguage('es').t('Question {number}', { number: 2 }), 'Pregunta 2');
  assert.equal(i18n.forLanguage(null).t('Apply for this role'), 'Apply for this role', 'a job without a language is in English');
  assert.equal(i18n.language, 'en');
  assert.equal(storage.has('pathway_ui_language'), false);
});

test('country names are shown in the job language but stored and checked in English', () => {
  const sandbox = { window: {}, document: {}, fetch() {}, Intl };
  vm.runInNewContext(read('geo.js'), sandbox);
  const G = sandbox.window.PathwayGeo;
  const brazil = G.countryItems('pt-BR').find(item => item.value === 'Brazil');
  assert.equal(brazil.label, 'Brasil');
  assert.equal(G.countryItems('en').find(item => item.value === 'Germany').label, 'Germany', 'English stays as before');
  assert.equal(G.countryValue('Estados Unidos', 'pt-BR'), 'United States');
  assert.equal(G.countryValue('united states', 'pt-BR'), 'United States', 'the English name is accepted too');
  assert.equal(G.countryLabel('Germany', 'es'), 'Alemania');
  assert.equal(G.countryValue('Atlantis', 'es'), 'Atlantis', 'unknown text is kept (the server rejects it)');
  assert.ok(G.countryItems('pt-BR').every(item => G.COUNTRY_NAMES.includes(item.value)));
  const candidate = read('candidate.js');
  assert.match(candidate, /state\.info\.country = G\.countryValue\(state\.info\.country, tr\.language\)/);
  assert.match(candidate, /<option value="\$\{C\.esc\(option\)\}">\$\{C\.esc\(t\(option\)\)\}<\/option>/, 'list values stay in English, only the text is translated');
});

test('the public page and the editor preview follow the job language, never the recruiter\'s', () => {
  const sql = read('supabase/migrations/20261105150000_published_flow_language.sql');
  assert.match(sql, /\|\| jsonb_build_object\('jobLanguage', f\.interview_language\)/);
  for (const filter of ["f.publication_status = 'published'", 'f.active_published_flow_id = pf.id', 'public.flow_data_is_valid(f.flow_data)', 'public.workspace_has_active_subscription(pf.workspace_id)']) assert.ok(sql.includes(filter), filter);
  assert.match(sql, /\(n\.node - 'autoFailOptions'\) - 'autoFailBelow'/, 'auto-fail rules stay hidden from candidates');
  const candidate = read('candidate.js');
  assert.match(candidate, /const jobLanguage = options\.language !== undefined \? options\.language : sourceFlow && sourceFlow\.jobLanguage;/);
  assert.match(candidate, /if \(I18N\) tr = I18N\.forLanguage\(jobLanguage\);/);
  assert.match(candidate, /G\.enhanceForm\(form, tr\)/);
  assert.ok(read('builder.js').includes("{ preview: true, onFinish: finish, language: flow.interviewLanguage || null, brandColor: companies.find(item => item.id === flow.companyId)?.primaryColor || '' }"), 'the editor preview uses the job language');
  const html = read('apply.html');
  const at = name => html.indexOf(`<script src="${name}?v=mw3-20261221b"></script>`);
  for (const file of ['locales/pt-BR.js', 'locales/es.js', 'i18n.js']) assert.ok(at(file) > 0 && at(file) < at('candidate.js'), `${file} loads before candidate.js`);
});

test('the confirmation e-mail is written in the job language; English stays exactly as before', async () => {
  const { buildConfirmationEmail, emailLanguage } = await import('../supabase/functions/applications/email.ts');
  assert.equal(emailLanguage('pt'), 'pt');
  assert.equal(emailLanguage(null), 'en');
  assert.equal(emailLanguage('fr'), 'en');
  const en = buildConfirmationEmail({ name: 'Alex', jobTitle: 'Cook', companyName: 'Acme', language: null });
  assert.equal(en.subject, 'We received your application for Cook at Acme');
  const pt = buildConfirmationEmail({ name: 'Ana', jobTitle: 'Advogada', companyName: 'Acme', language: 'pt' });
  assert.equal(pt.subject, 'Recebemos sua candidatura para Advogada – Acme');
  assert.match(pt.text, /^Olá, Ana,/);
  assert.match(pt.html, /<html lang="pt-BR">/);
  assert.match(pt.html, /Obrigado por se candidatar, Ana\./);
  const es = buildConfirmationEmail({ name: '', jobTitle: 'Chef', companyName: 'Acme', language: 'es' });
  assert.equal(es.subject, 'Recibimos su postulación para Chef – Acme');
  assert.match(es.text, /^Hola:/);
  assert.match(es.html, /Gracias por postularse\./);
  const index = read('supabase/functions/applications/index.ts');
  assert.match(index, /select\("id,workspace_id,publication_status,active_published_flow_id,interview_language,closes_at"\)/);
  assert.match(index, /sendApplicationConfirmation\(submissionKey, normalized\.email, normalized\.name, active\.snapshot, active\.flow\.interview_language\)/);
});

test('the hiring app loads the dictionaries and i18n.js before the app code, and Settings saves the language in the profile', () => {
  const html = read('index.html');
  const at = name => html.indexOf(`<script src="${name}?v=mw3-20261221b"></script>`);
  for (const file of ['locales/pt-BR.js', 'locales/es.js', 'i18n.js']) assert.ok(at(file) > 0, `${file} is loaded`);
  assert.ok(at('i18n.js') < at('backend.js') && at('i18n.js') < at('auth.js') && at('i18n.js') < at('builder.js'));
  const builder = read('builder.js');
  assert.match(builder, /const \{ t, tn \} = window\.PathwayI18n;/);
  assert.match(builder, /id="settings-language"/);
  assert.match(builder, /window\.PathwayBackend\.updateMyLanguage\(chosen\)/);
  // a profile with no language gets the one the browser shows, so the e-mails to the hiring team (written by the server) are not English by default
  assert.match(builder, /window.PathwayI18n.preference || window.PathwayI18n.language/);
  assert.match(builder, /if \(myProfile\) window\.PathwayI18n\.setPreference\(myProfile\.uiLanguage \|\| null\);/);
  const backend = read('backend.js');
  assert.match(backend, /select\('first_name,last_name,ui_language'\)/);
  assert.match(backend, /update\(\{ ui_language: value \}\)/);
  assert.match(backend, /updateMyLanguage,/);
});

test('the migration limits the language to the three codes and lets a person update only that column of their own row', () => {
  const sql = read('supabase/migrations/20261105120000_profile_ui_language.sql');
  assert.match(sql, /add column if not exists ui_language text/);
  assert.match(sql, /check \(ui_language is null or ui_language in \('en', 'pt-BR', 'es'\)\)/);
  assert.match(sql, /grant update \(ui_language\) on public\.profiles to authenticated;/);
  assert.doesNotMatch(sql, /grant update on public\.profiles/);
});

test('the standard board stages and the AI interview tags of the cards are translated (their keys never change)', () => {
  const { locales } = loadI18n();
  const builder = read('builder.js');
  const stages = builder.match(/const standardApplicantStages = \[([\s\S]*?)\n  \];/)[1];
  const labels = [...stages.matchAll(/label: '([^']+)'/g)].map(match => match[1]);
  assert.equal(labels.length, 12);
  const tagBlock = builder.slice(builder.indexOf('const AI_BLOCK_TEXT = {'), builder.indexOf('// The impression is shown as a thumb'));
  const tags = [...tagBlock.matchAll(/\['([^']+)', '(?:wait|ok|warn|muted)'\]|\[\s*'([^']+)', '[^']+'\]|\['(Interview waiting)'\]/g)].map(match => match[1] || match[2] || match[3]);
  assert.ok(tags.length >= 13, 'the tag texts are found');
  for (const code of LOCALES) {
    const missing = [...labels, ...tags].filter(text => !(text in locales[code]));
    assert.deepEqual(missing, [], `${code} is missing stage or tag texts`);
  }
  assert.match(builder, /standardApplicantStages\.forEach\(stage => \{ const english = stage\.label; Object\.defineProperty\(stage, 'label', \{ get: \(\) => t\(english\), enumerable: true \}\); \}\);/);
});

test('on a phone the header upgrade button uses a short label, so longer languages do not wrap it onto three lines', () => {
  const builder = read('builder.js');
  assert.ok(builder.includes(`id="upgrade-to-publish" aria-label="\${t('Upgrade to publish')}"><span class="upgrade-long">\${t('Upgrade to publish')}</span><span class="upgrade-short">\${t('Upgrade')}</span>`));
  const css = read('styles.css');
  assert.ok(css.includes('.upgrade-short{display:none}@media(max-width:760px){#upgrade-to-publish .upgrade-long{display:none}#upgrade-to-publish .upgrade-short{display:inline}}'));
});
