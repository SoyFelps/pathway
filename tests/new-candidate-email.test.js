// E-mail to the team about new candidates (owner decisions 2026-12-17): the e-mail builder, the database rules and the app wiring
// (the "Configure notifications" window of the Notifications page and the link that opens a job's board in the right workspace).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const FN = 'supabase/functions/new-candidate-email/';
const MIGRATION = 'supabase/migrations/20261218090000_new_candidate_email.sql';

function loadEmail() {
  const src = stripTypeScriptTypes(read(FN + 'email.ts')).replace(/^export /gm, '');
  return new Function(src + ';return { buildDigestEmail, namesLine, boardUrl, mailLanguage };')();
}
const WS = '11111111-2222-3333-4444-555555555555';
const JOB = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

test('the e-mail lists each job with its count, the first names and a link that opens the board in the right workspace', () => {
  const m = loadEmail();
  const mail = m.buildDigestEmail({ language: 'pt-BR', mode: 'daily', workspaceId: WS, workspaceName: 'Acme', appUrl: 'https://nellio.app/',
    jobs: [{ flowId: JOB, jobTitle: 'Designer', companyName: 'LoodleNoodle', count: 7, names: ['Ana Souza', 'Bruno Lima', 'Caio', 'Dani', 'Eva'] }] });
  assert.equal(mail.subject, '7 candidatos novos em Acme');
  assert.ok(mail.text.includes('Designer · LoodleNoodle'));
  assert.ok(mail.text.includes('7 candidatos novos – Ana, Bruno, Caio, Dani, Eva e mais 2'), 'first names only, at most five');
  assert.ok(mail.text.includes(`Ver candidatos: https://nellio.app/#applicants=${JOB}&workspace=${WS}`));
  assert.ok(mail.html.includes('Resumo diário') && mail.html.includes('nellio-email-header.png'));
  assert.equal(m.buildDigestEmail({ language: 'en', mode: 'instant', workspaceId: WS, workspaceName: 'Acme', appUrl: 'https://nellio.app', jobs: [{ flowId: JOB, jobTitle: 'X', count: 1, names: ['Zoe'] }] }).subject, '1 new candidate in Acme');
  assert.ok(m.buildDigestEmail({ language: 'es', mode: 'instant', workspaceId: WS, workspaceName: 'Acme', appUrl: 'https://nellio.app/', jobs: [{ flowId: JOB, jobTitle: 'X', count: 2, names: ['Zoe', 'Ana'] }] }).text.includes('2 candidatos nuevos – Zoe y Ana'));
});

test('names: one, two, and more than the five listed', () => {
  const m = loadEmail();
  assert.equal(m.namesLine('en', ['Ana Souza'], 1), 'Ana');
  assert.equal(m.namesLine('en', ['Ana', 'Bia'], 2), 'Ana and Bia');
  assert.equal(m.namesLine('en', ['Ana', 'Bia', 'Cid', 'Dan', 'Eli'], 6), 'Ana, Bia, Cid, Dan, Eli and 1 more');
  assert.equal(m.namesLine('pt', [], 3), '');
});

test('the e-mail escapes what people typed and has no link to change or turn it off (owner decision)', () => {
  const m = loadEmail();
  const mail = m.buildDigestEmail({ language: 'en', mode: 'daily', workspaceId: WS, workspaceName: '<b>Acme</b>', appUrl: 'https://nellio.app/',
    jobs: [{ flowId: JOB, jobTitle: 'Dev <script>x</script>', companyName: 'A&B', count: 1, names: ['<img src=x>'] }] });
  assert.ok(!mail.html.includes('<script>') && !mail.html.includes('<img src=x') && !mail.html.includes('<b>Acme'));
  assert.ok(mail.html.includes('A&amp;B'));
  assert.equal((mail.html.match(/<a /g) || []).length, 1, 'only the link to the job board');
  assert.ok(!/unsubscribe|turn (it )?off|desligar|settings/i.test(mail.text));
});

test('migration: explicit grants, the browser only uses the functions, the bell rules and the 8 AM / 15-minute rules', () => {
  const sql = read(MIGRATION);
  assert.ok(sql.includes('alter table public.new_candidate_email_settings enable row level security;'));
  assert.ok(sql.includes('revoke all on public.new_candidate_email_settings from public, anon, authenticated;'));
  assert.ok(sql.includes('grant all on public.new_candidate_email_settings to service_role;'));
  assert.ok(!/grant [^;]* on public\.new_candidate_email_settings to authenticated/.test(sql), 'the browser never reads the table');
  for (const fn of ['get_new_candidate_email_setting(uuid)', 'set_new_candidate_email_setting(uuid, text)', 'set_my_time_zone(text)']) assert.ok(sql.includes(`grant execute on function public.${fn} to authenticated;`), fn);
  for (const fn of ['new_candidate_email_due(integer)', 'new_candidate_email_done(uuid, uuid, timestamptz, date, boolean)', 'new_candidates_for_person(uuid, uuid, timestamptz, timestamptz)', 'new_candidate_email_eligible(uuid, uuid)']) {
    assert.ok(sql.includes(`revoke all on function public.${fn} from public, anon, authenticated;`) && sql.includes(`grant execute on function public.${fn} to service_role;`), fn);
  }
  assert.match(sql, /mode text not null default 'daily' check \(mode in \('daily', 'instant', 'off'\)\)/);
  assert.match(sql, /v_local::time < time '08:00'/);
  assert.match(sql, /v_now - interval '15 minutes'/);
  assert.match(sql, /greatest\(r\.covered_until, v_now - interval '24 hours'\)/);
  assert.match(sql, /cand\.current_status <> 'failed'/);
  assert.match(sql, /group by a\.flow_id, lower\(btrim\(a\.candidate_email\)\)/, 'repeat applications are one candidate');
  assert.match(sql, /cardinality\(f\.responsible_user_ids\) = 0 or p_user_id = any \(f\.responsible_user_ids\)/);
  assert.match(sql, /not public\.workspace_is_frozen\(p_workspace_id\)/);
  assert.match(sql, /'America\/Sao_Paulo'/);
  assert.match(sql, /cron\.schedule\('new-candidate-email-tick', '\*\/5 \* \* \* \*'/);
});

test('the function only has the tick and reports every e-mail back to the database', () => {
  const src = read(FN + 'index.ts');
  assert.match(src, /body\.action !== "tick"/);
  assert.match(src, /rpc\("new_candidate_email_due"/);
  assert.match(src, /rpc\("new_candidate_email_done"/);
  assert.match(src, /`Nellio <\$\{EMAIL_FROM_ADDRESS\}>`/, 'sent as Nellio from the no-reply address');
  assert.doesNotThrow(() => new Function(stripTypeScriptTypes(src).replace(/^import\s[\s\S]*?;[ \t]*$/gm, '').replace(/^export /gm, '').replace('Deno.serve(', '(')), 'valid code');
});

test('app: "Configure notifications" on the Notifications page, the time zone, and the e-mail link opens the job in its workspace', () => {
  const builder = read('builder.js');
  assert.ok(builder.includes('id="notif-configure"') && builder.includes('async function showNotificationSettings()'));
  assert.ok(builder.includes("getNewCandidateEmailSetting(ws.id)") && builder.includes("setNewCandidateEmailSetting(ws.id, chosen)"));
  assert.ok(builder.includes("requestedPage.startsWith('applicants=')"));
  const backend = read('backend.js');
  for (const name of ['getNewCandidateEmailSetting', 'setNewCandidateEmailSetting']) assert.ok(backend.includes(`    ${name},\n`), name + ' exported');
  assert.ok(backend.includes("client.rpc('set_my_time_zone'"));
  assert.ok(backend.includes('if (!preferredWorkspaceId) preferredWorkspaceId = workspaceFromAddress();'));
});
