// Behavioral profile (plano-teste-comportamental.md): the scoring rules, the browser and server lists staying identical, the database
// rules (grants, triggers, the Nellio profile that no company reads), the e-mails, the public page and the app screens.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const loadLogic = () => import('../supabase/functions/behavior-test/logic.ts');
const loadEmail = () => import('../supabase/functions/behavior-test/email.ts');
const migration = read('supabase/migrations/20261208100000_behavior_test.sql');
const index = read('supabase/functions/behavior-test/index.ts');

function browserBehavior() {
  const context = vm.createContext({ window: {} });
  vm.runInContext(read('behavior-statements.js'), context);
  return JSON.parse(JSON.stringify({ ...context.window.NellioBehavior, pair: undefined, spectrum: undefined }));
}
function locale(code) {
  const context = vm.createContext({ window: {} });
  vm.runInContext(read(`locales/${code}.js`), context);
  return context.window.PathwayLocales[code];
}
// Answers that put every scored pair at `value` toward the RIGHT style, whatever side the screen showed it on.
function answersToward(order, value, checks = value) {
  const out = {};
  for (const item of order) {
    const v = item.id.startsWith('check_') ? checks : value;
    out[item.id] = item.s ? 3 - v : 3 + v;
  }
  return out;
}

test('the browser and the server have the same 46 pairs in the same 7 spectra, and every text is translated', async () => {
  const { PAIRS, SPECTRA, STATEMENT_SET } = await loadLogic();
  const B = browserBehavior();
  assert.equal(PAIRS.length, 46);
  assert.equal(B.SET, STATEMENT_SET);
  assert.deepEqual(B.PAIRS.map(p => [p.id, p.spectrum, p.check || null]), PAIRS.map(p => [p.id, p.spectrum, p.check || null]));
  assert.deepEqual(B.SPECTRA.map(s => s.key), [...SPECTRA]);
  for (const s of SPECTRA) assert.equal(PAIRS.filter(p => p.spectrum === s && !p.check).length, 6, s);
  const texts = [B.BALANCED.label, B.BALANCED.profile, ...B.PAIRS.flatMap(p => [p.left, p.right]),
    ...B.SPECTRA.flatMap(s => [s.label, ...['left', 'right'].flatMap(side => [s[side].label, s[side].profile, s[side].question])])];
  assert.equal(new Set(texts).size, texts.length, 'no text is used twice');
  for (const code of ['pt-BR', 'es']) {
    const dictionary = locale(code);
    for (const text of texts) assert.ok(dictionary[text], `${code}: ${text}`);
  }
  for (const text of texts) assert.doesNotMatch(text, /["'<>`]/, 'typographic quotes only (the dictionaries refuse straight ones)');
});

test('each person gets every pair once, random sides, and a coherence pair shown the other way round, away from its pair', async () => {
  const { shuffledOrder, validOrder, PAIRS } = await loadLogic();
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let run = 0; run < 30; run++) {
    const order = shuffledOrder(random);
    assert.equal(validOrder(order), true);
    const at = new Map(order.map((o, i) => [o.id, i]));
    const side = new Map(order.map(o => [o.id, o.s]));
    for (const p of PAIRS.filter(x => x.check)) {
      assert.notEqual(side.get(p.id), side.get(p.check), 'inverted sides');
      assert.ok(Math.abs(at.get(p.id) - at.get(p.check)) >= 5, 'never right next to its pair');
    }
  }
  const order = shuffledOrder();
  assert.equal(validOrder(order.slice(1)), false);
  assert.equal(validOrder([...order.slice(1), { id: order[1].id, s: 0 }]), false, 'a repeated pair');
  assert.equal(validOrder(order.map(o => ({ ...o, s: 2 }))), false);
  assert.equal(validOrder('x'), false);
});

test('answers: every pair once, 1 to 5; progress keeps only the valid ones', async () => {
  const { checkAnswers, cleanProgress, shuffledOrder } = await loadLogic();
  const order = shuffledOrder();
  const all = answersToward(order, 0);
  assert.equal(checkAnswers(all).ok, true);
  const { [order[0].id]: _, ...missing } = all;
  assert.equal(checkAnswers(missing).error, 'Answer every pair of statements.');
  assert.equal(checkAnswers({ ...all, [order[0].id]: 6 }).error, 'Send a valid request.');
  assert.equal(checkAnswers({ ...all, nope: 3 }).error, 'Send a valid request.');
  assert.equal(checkAnswers({ ...all, [order[0].id]: 2.5 }).ok, false);
  assert.equal(checkAnswers([1, 2]).ok, false);
  assert.deepEqual(cleanProgress({ org_1: 2, org_2: 9, nope: 1, social_1: '3' }), { org_1: 2 });
  assert.deepEqual(cleanProgress(null), {});
});

test('scoring undoes the swapped sides: positions, bands, and the coherence note', async () => {
  const { shuffledOrder, resultOf, bandOf, towardRight, validResult, candidateView, SPECTRA } = await loadLogic();
  assert.equal(towardRight(1, 0), -2);
  assert.equal(towardRight(1, 1), 2);
  assert.equal(towardRight(3, 1), 0);
  assert.deepEqual([-100, -50, -49, -20, -19, 0, 19, 20, 49, 50, 100].map(bandOf),
    ['left_strong', 'left_strong', 'left_light', 'left_light', 'balanced', 'balanced', 'balanced', 'right_light', 'right_light', 'right_strong', 'right_strong']);
  const order = shuffledOrder();
  const right = resultOf(order, answersToward(order, 2));
  for (const s of SPECTRA) assert.deepEqual(right.spectra[s], { position: 100, band: 'right_strong' });
  const left = resultOf(order, answersToward(order, -1));
  for (const s of SPECTRA) assert.deepEqual(left.spectra[s], { position: -50, band: 'left_strong' });
  const middle = resultOf(order, answersToward(order, 0));
  for (const s of SPECTRA) assert.deepEqual(middle.spectra[s], { position: 0, band: 'balanced' });
  // consistent answers are coherent; the same answer everywhere (90%+) is not, nor are 2+ coherence pairs strongly the other way
  assert.equal(left.coherent, true);
  const same = {};
  for (const o of order) same[o.id] = 3;
  assert.deepEqual(resultOf(order, same).flags, ['same_answers']);
  const flipped = resultOf(order, answersToward(order, 1, -2));
  assert.deepEqual(flipped.flags, ['checks']);
  assert.equal(flipped.coherent, false);
  assert.equal(resultOf(order, answersToward(order, 1, -1)).coherent, true, 'light disagreement on both sides is not careless');
  assert.equal(validResult(right), true);
  assert.equal(validResult({ ...right, spectra: { ...right.spectra, org: { position: 10, band: 'right_strong' } } }), false, 'band must match the position');
  assert.equal(validResult({ ...right, set: 'v0' }), false);
  assert.deepEqual(Object.keys(candidateView(flipped)), ['spectra'], 'the candidate never sees the coherence note');
});

test('a kept profile lasts 6 calendar months from the test it came from', async () => {
  const { profileExpiry } = await loadLogic();
  assert.equal(profileExpiry(new Date('2026-12-07T10:00:00Z')).toISOString(), '2027-06-07T10:00:00.000Z');
});

test('the e-mail is in the job language, carries the company and the deadline, and escapes what people typed', async () => {
  const { buildCandidateEmail } = await loadEmail();
  const base = { candidateName: 'Ana <b>', jobTitle: 'Analyst', companyName: 'Acme', pageUrl: 'https://nellio.app/behavior.html#x', expiresAt: new Date('2026-12-14T12:00:00Z') };
  const pt = buildCandidateEmail({ ...base, kind: 'invite', language: 'pt' });
  assert.equal(pt.subject, 'Teste de perfil comportamental: Analyst – Acme');
  assert.match(pt.html, /Olá, Ana &lt;b&gt;,/);
  assert.match(pt.text, /14 de dezembro de 2026/);
  assert.match(pt.html, /behavior\.html#x/);
  assert.equal(pt.fromName, 'Acme via Nellio');
  assert.match(buildCandidateEmail({ ...base, kind: 'reminder', language: 'es' }).subject, /^Recordatorio/);
  assert.match(buildCandidateEmail({ ...base, kind: 'resend', language: 'xx' }).html, /Here is your link again/);
  assert.doesNotMatch(pt.html, /personalidade|personality/i, 'never called a personality test');
});

test('the subject alone tells the behavioral test from the culture fit test, in every language and kind', async () => {
  const behavior = await loadEmail();
  const culture = await import('../supabase/functions/culture-test/email.ts');
  const base = { candidateName: 'Ana', jobTitle: 'Analyst', companyName: 'Acme', pageUrl: 'https://nellio.app/x.html#x', expiresAt: new Date('2026-12-14T12:00:00Z') };
  const names = { en: ['Behavioral profile test', 'Culture fit test'], pt: ['perfil comportamental', 'fit cultural'], es: ['perfil conductual', 'fit cultural'] };
  for (const language of ['en', 'pt', 'es']) for (const kind of ['invite', 'reminder', 'resend']) {
    const b = behavior.buildCandidateEmail({ ...base, kind, language }).subject;
    const c = culture.buildCandidateEmail({ ...base, kind, language }).subject;
    assert.notEqual(b, c, `${language} ${kind}`);
    assert.match(b, new RegExp(names[language][0], 'i'), b);
    assert.match(c, new RegExp(names[language][1], 'i'), c);
    assert.match(b, /Analyst – Acme$/);
    assert.match(c, /Analyst – Acme$/);
  }
});

test('database: new column key everywhere, explicit grants, the Nellio profile closed to every browser role and never cascaded', () => {
  assert.match(migration, /status in \('failed', 'new', 'screening', 'team_fit', 'behavioral', 'skill_fit', 'ai_interview'/);
  assert.match(migration, /array\['failed', 'new', 'screening', 'team_fit', 'behavioral', 'skill_fit'/);
  assert.equal((migration.match(/"team_fit","behavioral","skill_fit"|'team_fit','behavioral','skill_fit'/g) || []).length, 2, 'create_custom_stage and save_board_settings');
  for (const table of ['behavior_profiles', 'behavior_tests', 'behavior_tokens', 'behavior_test_events', 'behavior_test_notice_seen']) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security;\\s*revoke all on public\\.${table} from public, anon, authenticated;`), table);
    assert.match(migration, new RegExp(`grant all on public\\.${table} to service_role;`), table);
  }
  const profiles = migration.slice(migration.indexOf('create table public.behavior_profiles'), migration.indexOf('create table public.behavior_tests'));
  assert.doesNotMatch(profiles, /references|workspace_id|grant select|to authenticated/, 'no company link, no browser access');
  assert.doesNotMatch(migration, /grant select[^;]*on public\.behavior_tokens/);
  const grant = migration.match(/grant select \(([^)]+)\)\s+on public\.behavior_tests to authenticated/)[1];
  for (const hidden of ['progress', 'item_order', 'lease_until', 'attempts']) assert.ok(!grant.includes(hidden), hidden + ' is not for the browser');
  assert.match(migration, /delete from public\.behavior_profiles where expires_at < now\(\)/, 'expired profiles go away');
  assert.match(migration, /cron\.schedule\('behavior-test-tick', '10 seconds'/);
  assert.match(migration, /grant execute on function public\.behavior_profile_erase\(text\) to service_role;/);
});

test('server: the profile is kept only with consent, reuse never renews it, the candidate never gets the coherence note', () => {
  assert.match(index, /if \(body\.keep === true\)/);
  assert.match(index, /complete\(test, saved\.result, saved\.completed_at\)/);
  const reuse = index.slice(index.indexOf('async function actionReuse'), index.indexOf('// Signed-in team'));
  assert.doesNotMatch(reuse, /behavior_profiles"\)\.upsert|expires_at:/, 'reuse leaves the 6 months alone');
  assert.match(index, /profile: t\.state === "completed" && validResult\(t\.result\) \? candidateView\(t\.result\)/);
  assert.match(index, /previous: previous \? \{ completedAt: previous\.completed_at, profile: candidateView\(previous\.result\) \}/);
  assert.doesNotMatch(index, /personality/i);
});

test('behavioral and culture pages paint their highlights with the company colour, like the job page', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  for (const file of ['behavior.js', 'culture.js', 'candidate.js']) {
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.match(source, /style\((?:view|brandView), \{ accents: true \}\)/, file + ' must pass { accents: true }');
  }
});

test('the team panel shows one point of attention per coherence flag, never a single generic warning', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const builder = fs.readFileSync(path.join(__dirname, '..', 'builder.js'), 'utf8');
  assert.match(builder, /checks: t\('Point of attention: in some similar pairs, the answers went to different sides\.'\)/);
  assert.match(builder, /same_answers: t\('Point of attention: 90% or more of the answers were the same button\.'\)/);
  assert.doesNotMatch(builder, /Some answers do not look consistent/);
  const logic = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'behavior-test', 'logic.ts'), 'utf8');
  for (const flag of ['checks', 'same_answers']) assert.match(logic, new RegExp('"' + flag + '"'), 'logic.ts must still raise the flag ' + flag);
});
