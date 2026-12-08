// Culture fit (plano-fit-cultural.md): the scoring rules, the browser and server lists staying identical, the database rules
// (grants, triggers, what the browser may read), the e-mails, the public page and the app screens.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const loadLogic = () => import('../supabase/functions/culture-test/logic.ts');
const loadEmail = () => import('../supabase/functions/culture-test/email.ts');
const migration = read('supabase/migrations/20261207100000_culture_fit.sql');
const index = read('supabase/functions/culture-test/index.ts');
const builder = read('builder.js');

function browserCulture() {
  const context = vm.createContext({ window: {} });
  vm.runInContext(read('culture-statements.js'), context);
  return JSON.parse(JSON.stringify({ ...context.window.NellioCulture, statement: undefined, dimensionLabel: undefined }));
}

// A valid funnel taken from a list order: the first 12 are "most", 6 and 3 of those; the 6 and 3 "least" from the end.
function funnelFrom(ids) {
  return { most12: ids.slice(0, 12), most6: ids.slice(0, 6), most3: ids.slice(0, 3), least6: ids.slice(-6), least3: ids.slice(-3) };
}

test('the browser and the server have the same 36 statements, in the same dimensions, and every text is translated', async () => {
  const { STATEMENTS, DIMENSIONS, STATEMENT_SET, STEPS } = await loadLogic();
  const C = browserCulture();
  assert.equal(STATEMENTS.length, 36);
  assert.equal(C.SET, STATEMENT_SET);
  assert.deepEqual(C.STATEMENTS.map(item => [item.id, item.dimension]), STATEMENTS.map(item => [item.id, item.dimension]));
  assert.deepEqual(C.DIMENSIONS.map(item => item.key), [...DIMENSIONS]);
  assert.deepEqual(C.STEPS.map(step => [step.key, step.from, step.count]), STEPS.map(step => [step.key, step.from, step.count]));
  for (const dimension of DIMENSIONS) assert.ok(STATEMENTS.filter(item => item.dimension === dimension).length >= 5, dimension + ' has enough statements');
  for (const code of ['pt-BR', 'es']) {
    const context = vm.createContext({ window: {} });
    vm.runInContext(read(`locales/${code}.js`), context);
    const dictionary = context.window.PathwayLocales[code];
    for (const item of [...C.STATEMENTS.map(s => s.text), ...C.DIMENSIONS.map(d => d.label)]) assert.ok(dictionary[item], `${code}: ${item}`);
    const F = fs.readFileSync(path.join(__dirname, '..', 'culture-funnel.js'), 'utf8');
    for (const match of F.matchAll(/^\s+(?:most12|most6|most3|least6|least3): '([^']+)'/gm)) assert.ok(dictionary[match[1]], `${code}: ${match[1]}`);
  }
});

test('the funnel is checked step by step: exact counts, no repeats, only from the list the step picks from', async () => {
  const { STATEMENTS, checkFunnel, checkStep, cleanProgress } = await loadLogic();
  const ids = STATEMENTS.map(item => item.id);
  const good = funnelFrom(ids);
  assert.equal(checkFunnel(good).ok, true);
  assert.equal(checkFunnel({ ...good, most12: ids.slice(0, 11) }).error, 'Choose the number of statements asked for.');
  assert.equal(checkFunnel({ ...good, most6: [...ids.slice(0, 5), ids[0]] }).error, 'Choose the number of statements asked for.', 'a repeated id');
  assert.equal(checkFunnel({ ...good, most6: ids.slice(6, 12).concat([]).slice(0, 5).concat(ids[20]) }).error, 'Send a valid request.', 'the 6 must come from the 12');
  assert.equal(checkFunnel({ ...good, least6: ids.slice(6, 12) }).error, 'Send a valid request.', 'the least ones cannot be among the 12 most');
  assert.equal(checkFunnel({ ...good, least3: ids.slice(0, 3) }).error, 'Send a valid request.');
  assert.equal(checkFunnel({ ...good, most3: ['nope', ids[1], ids[2]] }).error, 'Send a valid request.');
  assert.equal(checkFunnel(null).ok, false);
  assert.equal(checkStep('most12', 'x', {}).ok, false);
  assert.deepEqual(Object.keys(cleanProgress({ most12: good.most12, most6: good.most6, most3: ['bad'], least6: good.least6 })), ['most12', 'most6'], 'progress keeps only the valid start');
  assert.deepEqual(cleanProgress('nope'), {});
});

test('points and the fit: identical answers are a high fit, opposite answers a low one; the panel gets dimensions, common and talk points', async () => {
  const { STATEMENTS, pointsOf, dimensionsOf, correlation, fitOf, levelOf, validScores, HIGH_FIT, MEDIUM_FIT } = await loadLogic();
  const ids = STATEMENTS.map(item => item.id);
  const funnel = funnelFrom(ids);
  const points = pointsOf(funnel);
  assert.deepEqual([points[ids[0]], points[ids[4]], points[ids[8]], points[ids[20]], points[ids[31]], points[ids[35]]], [3, 2, 1, 0, -2, -3]);
  assert.equal(Object.values(points).reduce((sum, value) => sum + value, 0), 3 * 3 + 3 * 2 + 6 * 1 - 3 * 2 - 3 * 3);
  assert.equal(validScores(points), true);
  assert.equal(validScores({ ...points, [ids[0]]: 4 }), false);
  assert.equal(validScores({}), false);
  const dims = dimensionsOf(points);
  assert.equal(Object.keys(dims).length, 7);
  assert.ok(Object.values(dims).every(value => value >= -3 && value <= 3));
  assert.equal(correlation(points, points), 1);
  const same = fitOf(points, funnel);
  assert.equal(same.level, 'high');
  assert.equal(same.score, 1);
  assert.ok(same.result.common.length > 0 && same.result.common.length <= 5);
  assert.equal(same.result.talk.length, 0);
  assert.deepEqual(same.result.candidateTop, funnel.most3);
  const opposite = fitOf(points, funnelFrom([...ids].reverse()));
  assert.equal(opposite.level, 'low');
  assert.ok(opposite.score < 0);
  assert.ok(opposite.result.talk.length > 0 && opposite.result.talk.length <= 5);
  assert.ok(opposite.result.talk.every(item => Math.abs(item.company - item.candidate) >= 3));
  assert.deepEqual([levelOf(HIGH_FIT), levelOf(MEDIUM_FIT), levelOf(MEDIUM_FIT - 0.001)], ['high', 'medium', 'low']);
  // Calibrated limits (2026-12-07): high from 0.40, medium from 0.25.
  assert.deepEqual([HIGH_FIT, MEDIUM_FIT], [0.4, 0.25]);
  assert.deepEqual([levelOf(0.399), levelOf(0.249)], ['medium', 'low']);
});

test('links: a random 43-character secret, only its hash stored; the order of the cards is a shuffle of all 36', async () => {
  const { newToken, hashToken, looksLikeToken, shuffledIds, STATEMENTS } = await loadLogic();
  const token = newToken();
  assert.equal(looksLikeToken(token), true);
  assert.notEqual(newToken(), token);
  assert.equal((await hashToken(token)).length, 64);
  assert.equal(looksLikeToken('short'), false);
  const order = shuffledIds(() => 0.5);
  assert.deepEqual([...order].sort(), STATEMENTS.map(item => item.id).sort());
  assert.ok(index.includes('token_hash: await hashToken(token)'), 'the database keeps the hash, never the link');
});

test('the database: new tables follow the explicit-grants rule and the browser never reads answers, the correlation or secrets', () => {
  for (const table of ['culture_profiles', 'culture_raters', 'culture_tests', 'culture_tokens', 'culture_test_events', 'culture_test_notice_seen']) {
    assert.ok(migration.includes(`alter table public.${table} enable row level security;`), table + ' RLS');
    assert.ok(migration.includes(`revoke all on public.${table} from public, anon, authenticated;`), table + ' revoke');
    assert.ok(migration.includes(`grant all on public.${table} to service_role;`), table + ' service role');
  }
  const testGrant = migration.match(/grant select \(([^)]+)\)\s+on public\.culture_tests to authenticated;/);
  assert.ok(testGrant, 'culture_tests: column grant');
  for (const hidden of ['answers', 'progress', 'company_scores', 'fit_score', 'lease_until', 'attempts', 'item_order']) assert.ok(!testGrant[1].split(',').map(item => item.trim()).includes(hidden), 'hidden: ' + hidden);
  const raterGrant = migration.match(/grant select \(([^)]+)\)\s+on public\.culture_raters to authenticated;/);
  assert.ok(raterGrant && !/\bprogress\b|item_order/.test(raterGrant[1]));
  assert.ok(!/grant [^;]*on public\.culture_tokens to authenticated/.test(migration), 'tokens: service role only');
  assert.ok(migration.includes("if new.status = 'team_fit' then"), 'entering the Culture Fit column creates the test');
  assert.ok(migration.includes("t.state in ('pending', 'blocked', 'invited')"), 'leaving the column cancels it only before the candidate started');
  assert.ok(migration.includes("cron.schedule('culture-test-tick', '10 seconds'"));
  const noSwitch = read('supabase/migrations/20261207120000_culture_fit_no_switch.sql');
  assert.ok(noSwitch.includes('drop column if exists culture_test_enabled') && noSwitch.includes('drop function if exists public.set_flow_culture_test'), 'no job switch: the test is always on');
  assert.ok(!noSwitch.slice(noSwitch.indexOf('create or replace function public.set_flow_updated_at')).includes("'culture_test_enabled'"), 'updated_at trigger no longer reads the dropped column');
});

test('the function: public actions by link, team actions signed in with permission checks, the plan and the overwrite of a culture', () => {
  for (const action of ['get', 'save', 'submit', 'tick', 'resend', 'cancel', 'inviteRater', 'resendRater', 'cancelRater', 'answerNow']) assert.ok(index.includes(`"${action}"`), action);
  assert.ok(index.includes('p_permission: "companies"'), 'company cultures need the Companies permission');
  assert.ok(index.includes('userClient.from("culture_tests").select("id").eq("id", id)'), 'a test is reached only if the database policy lets the person read it');
  assert.ok(index.includes('await planActive('), 'paid plans only');
  assert.ok(index.includes('{ onConflict: "company_id" }'), 'a new answer replaces the culture of the company');
  assert.ok(index.includes('.eq("blocked_reason", "no_culture")'), 'saving a culture sends the tests that were waiting for it');
  assert.ok(index.includes('company_scores: culture!.scores'), 'a sent test keeps the culture of that day');
  assert.ok(index.includes('`${APP_URL}culture.html#${token}`'), 'the secret is after the #, never sent to the server in the URL');
  assert.ok(!/fit_score/.test(read('backend.js')), 'the browser never asks for the correlation');
});

test('e-mails: the candidate e-mail follows the job language and carries the company brand; the rater e-mail the inviter language', async () => {
  const { buildCandidateEmail, buildRaterEmail } = await loadEmail();
  const base = { candidateName: 'Ana <b>', jobTitle: 'Designer', companyName: 'Acme', pageUrl: 'https://nellio.app/culture.html#abc', expiresAt: new Date('2026-12-14T12:00:00Z'), brandLogoUrl: null, brandColor: '#123456' };
  for (const language of ['en', 'pt', 'es']) {
    const mail = buildCandidateEmail({ ...base, kind: 'invite', language });
    assert.ok(mail.subject && mail.text.includes(base.pageUrl) && mail.html.includes(base.pageUrl), language);
    assert.ok(!mail.html.includes('Ana <b>'), 'names are escaped');
    assert.ok(mail.html.includes('#123456'), 'company colour');
  }
  assert.notEqual(buildCandidateEmail({ ...base, kind: 'invite', language: 'pt' }).subject, buildCandidateEmail({ ...base, kind: 'invite', language: 'en' }).subject);
  assert.notEqual(buildCandidateEmail({ ...base, kind: 'reminder', language: 'en' }).subject, buildCandidateEmail({ ...base, kind: 'invite', language: 'en' }).subject);
  const rater = buildRaterEmail({ kind: 'invite', language: 'es', raterName: 'Luis', inviterName: 'Marta', companyName: 'Acme', message: 'Gracias', pageUrl: base.pageUrl, expiresAt: base.expiresAt, brandLogoUrl: null, brandColor: null });
  assert.ok(rater.text.includes('Gracias') && rater.html.includes(base.pageUrl));
});

test('the public page and the app: same funnel component, the panel tab, the bell, the job switch and the company culture', () => {
  const html = read('culture.html');
  for (const file of ['culture-statements.js', 'culture-funnel.js', 'culture.js', 'company-brand.js', 'i18n.js']) assert.ok(html.includes(`<script src="${file}?v=`), 'culture.html loads ' + file);
  assert.ok(html.includes('noindex') && html.includes('no-referrer'));
  const app = read('index.html');
  assert.ok(app.includes('<script src="culture-statements.js?v=') && app.includes('<script src="culture-funnel.js?v='));
  assert.ok(read('culture.js').includes('window.NellioCultureFunnel.mount('));
  assert.ok(builder.includes('window.NellioCultureFunnel.mount('), 'the app uses the same funnel to answer a company culture');
  assert.ok(builder.includes("{ key: 'team_fit', label: 'Culture Fit', color: 'stage-team-fit' }"), 'the column is now called Culture Fit (key unchanged)');
  for (const piece of ['data-right-tab="culture"', 'mountCulturePanel(', 'listCultureTestNotices(', 'markCultureTestNoticeSeen(', 'showCompanyCulture(', 'listCultureTestEvents(']) assert.ok(builder.includes(piece), piece);
});

// Reuse of a candidate's answers for 6 months (owner decision 2026-12-08), like the behavioral profile but keeping the ANSWERS.
const reuseMigration = read('supabase/migrations/20261208140000_culture_reuse.sql');
const culturePage = read('culture.js');

test('kept answers last 6 calendar months from the questionnaire they came from', async () => {
  const { profileExpiry } = await loadLogic();
  assert.equal(profileExpiry(new Date('2026-12-08T10:00:00Z')).toISOString(), '2027-06-08T10:00:00.000Z');
});

test('database: the kept answers are closed to every browser role, have no company link and go away when they expire', () => {
  assert.match(reuseMigration, /alter table public\.culture_answer_profiles enable row level security;\s*revoke all on public\.culture_answer_profiles from public, anon, authenticated;\s*grant all on public\.culture_answer_profiles to service_role;/);
  const table = reuseMigration.slice(reuseMigration.indexOf('create table public.culture_answer_profiles'), reuseMigration.indexOf('create index culture_answer_profiles'));
  assert.doesNotMatch(table, /references|workspace_id|company_id/, 'no company link');
  assert.doesNotMatch(reuseMigration, /grant select[^;]*culture_answer_profiles|culture_answer_profiles to authenticated/);
  assert.match(reuseMigration, /grant select \(reused_from_completed_at\) on public\.culture_tests to authenticated;/);
  assert.match(reuseMigration, /'completed', 'reused', 'expired'/);
  assert.match(reuseMigration, /delete from public\.culture_answer_profiles where expires_at < now\(\);/);
  assert.match(reuseMigration, /grant execute on function public\.culture_answer_profile_erase\(text\) to service_role;/);
});

test('server: answers are kept only with consent, a reuse is scored against the new culture and never renews the 6 months', () => {
  assert.match(index, /if \(body\.keep === true\)/);
  const reuse = index.slice(index.indexOf('async function actionReuse'), index.indexOf('// Signed-in team'));
  assert.match(reuse, /fitOf\(test\.company_scores, funnel\.value\)/, 'compared with THIS test\'s culture');
  assert.match(reuse, /reused_from_completed_at: saved\.completed_at/);
  assert.doesNotMatch(reuse, /culture_answer_profiles"\)\.upsert|expires_at:/, 'reuse leaves the 6 months alone');
  assert.match(index, /if \(action === "reuse"\) return await actionReuse\(req, body\);/);
  // only the holder of an open candidate link sees the date and the 3 statements that mattered most; never a score
  assert.match(index, /previous: previous \? \{ completedAt: previous\.completed_at, top: previous\.answers\.most3 \} : null/);
});

test('candidate page: the consent box starts unticked and says the answers are kept; the reuse screen lets the candidate choose', () => {
  assert.match(culturePage, /<input type="checkbox" id="culture-keep">/);
  assert.doesNotMatch(culturePage, /id="culture-keep" checked/);
  assert.match(culturePage, /keep: root\.querySelector\('#culture-keep'\)\.checked/);
  assert.match(culturePage, /Nellio keeps the order in which you sorted the statements/);
  assert.match(culturePage, /action: 'reuse', token/);
  assert.match(culturePage, /id="culture-again"/);
  assert.match(culturePage, /view\.kind === 'candidate' && view\.previous\) renderReuse\(\)/);
  assert.match(builder, /Answers reused from a questionnaire taken on \{date\}\./);
});
