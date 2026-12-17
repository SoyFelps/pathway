// Automatic rejection e-mail (owner decisions 2026-12-17): the e-mail builder, the default texts shared by the app and the function,
// the database rules of the migration and the app wiring (Companies page, candidate panel, selection bar, Logs).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const FN = 'supabase/functions/rejection-email/';

function loadEmail() {
  const src = ['brand-mail.ts', 'email.ts'].map(f => stripTypeScriptTypes(read(FN + f))).join('\n').replace(/^import\s[\s\S]*?;[ \t]*$/gm, '').replace(/^export /gm, '');
  return new Function(src + ';return { buildRejectionEmail, DEFAULT_BODY, fillPlaceholders };')();
}
function loadLocales() {
  const window = {};
  for (const file of ['locales/pt-BR.js', 'locales/es.js']) new Function('window', read(file))(window);
  return window.PathwayLocales;
}

test('the default text of the app (English key) and its pt-BR / es translations are the default texts of the e-mail', () => {
  const m = loadEmail();
  const builder = read('builder.js');
  const key = builder.match(/const REJECTION_DEFAULT_BODY = `([^`]*)`;/)[1];
  assert.equal(key, m.DEFAULT_BODY.en);
  const locales = loadLocales();
  assert.equal(locales['pt-BR'][key], m.DEFAULT_BODY.pt);
  assert.equal(locales.es[key], m.DEFAULT_BODY.es);
  for (const lang of ['en', 'pt', 'es']) for (const token of ['{name}', '{job}', '{company}']) assert.ok(m.DEFAULT_BODY[lang].includes(token), lang + ' ' + token);
});

test('the e-mail follows the job language with the default text, and uses the company text as written (any language)', () => {
  const m = loadEmail();
  const base = { candidateName: 'Ana Maria Bonna', jobTitle: 'Advogado', companyName: 'FrontCore' };
  const pt = m.buildRejectionEmail({ ...base, language: 'pt' });
  assert.equal(pt.subject, 'Sobre sua candidatura para Advogado – FrontCore');
  assert.ok(pt.text.startsWith('Olá, Ana,'), 'first name only');
  assert.ok(pt.text.includes('vaga de Advogado na FrontCore') && pt.text.includes('Equipe FrontCore'));
  assert.ok(pt.text.includes('Este endereço não recebe respostas.'));
  assert.ok(!/\{(name|job|company)\}/.test(pt.text + pt.html), 'every placeholder is filled');
  assert.equal(pt.fromName, 'FrontCore');
  assert.ok(m.buildRejectionEmail({ ...base, language: 'es' }).subject.startsWith('Sobre tu postulación a Advogado'));
  assert.ok(m.buildRejectionEmail({ ...base, language: null }).subject.startsWith('About your application for Advogado'), 'no language = English');
  const custom = m.buildRejectionEmail({ ...base, language: 'es', customBody: 'Dear {name},\n\nThanks for applying to {job}.\n\n{company} HR {unknown}' });
  assert.ok(custom.text.startsWith('Dear Ana,\n\nThanks for applying to Advogado.\n\nFrontCore HR {unknown}'), 'the company text, as written');
  assert.ok(custom.subject.startsWith('Sobre tu postulación'), 'the subject still follows the job language');
});

test('the e-mail escapes what people typed and has no button or link of its own', () => {
  const m = loadEmail();
  const mail = m.buildRejectionEmail({ language: 'en', candidateName: '<b>Eve</b>', jobTitle: 'Dev <script>alert(1)</script>', companyName: 'A&B', customBody: 'Hi {name} <img src=x onerror=alert(1)>\nsecond line' });
  assert.ok(!mail.html.includes('<script>') && !mail.html.includes('<img src=x') && !mail.html.includes('<b>Eve'));
  assert.ok(mail.html.includes('A&amp;B') && mail.html.includes('<br>second line'));
  assert.ok(!mail.html.includes('<a '), 'no button: the candidate has nothing to click');
});

test('migration: explicit grants, the browser never writes, and the owner rules are in the triggers', () => {
  const sql = read('supabase/migrations/20261217100000_rejection_email.sql');
  for (const table of ['company_rejection_settings', 'rejection_emails']) {
    assert.ok(sql.includes(`alter table public.${table} enable row level security;`), table + ' RLS');
    assert.ok(sql.includes(`revoke all on public.${table} from public, anon, authenticated;`), table + ' revoke');
    assert.ok(sql.includes(`grant all on public.${table} to service_role;`), table + ' service role');
  }
  assert.ok(!/grant (insert|update|delete)[^;]* to authenticated/.test(sql), 'the browser only reads; writes go through the functions');
  assert.ok(!/grant select \([^)]*(lease_until|attempts|next_at)/.test(sql), 'worker columns are not granted');
  assert.match(sql, /now\(\) \+ interval '24 hours'/);
  assert.match(sql, /cancel_reason = 'left_failed'/);
  assert.match(sql, /cancel_reason = 'turned_off'/);
  assert.match(sql, /a\.id <> new\.id\) then\s+return null;/, 'a repeat application that inherits Failed sends nothing');
  assert.match(sql, /where rejection_emails_one_pending_idx|create unique index rejection_emails_one_pending_idx on public\.rejection_emails \(flow_id, candidate_email\) where state = 'pending'/);
  assert.match(sql, /workspace_user_has_permission\(v_workspace, 'companies'\)/);
  assert.match(sql, /workspace_user_has_permission\(r\.workspace_id, 'applicants'\)/);
  assert.match(sql, /cron\.schedule\('rejection-email-tick', '\* \* \* \* \*'/);
});

test('the function only has the tick, re-checks before sending, and skips workspaces scheduled for deletion', () => {
  const src = read(FN + 'index.ts');
  assert.match(src, /body\.action !== "tick"/);
  assert.match(src, /workspace_deletion_schedules/);
  assert.match(src, /!setting\?\.enabled[^\n]*turned_off/);
  assert.match(src, /status === "failed"\)\)[^\n]*not_failed/);
  assert.match(src, /`rejection\/\$\{row\.id\}`/, 'one idempotency key per e-mail: never sent twice');
  assert.doesNotThrow(() => new Function(stripTypeScriptTypes(src).replace(/^import\s[\s\S]*?;[ \t]*$/gm, '').replace(/^export /gm, '').replace('Deno.serve(', '(')), 'valid code');
});

test('app wiring: Companies card and modal, the panel link, the selection bar button and the Logs lines', () => {
  const builder = read('builder.js');
  assert.ok(builder.includes('data-rejection-company=') && builder.includes('function showCompanyRejection(company)'));
  assert.ok(builder.includes("listCompanyRejectionSettings(workspace.id)"));
  assert.ok(builder.includes("id=\"select-cancel-rejection\"") && builder.includes('async function cancelSelectedRejections(groups)'));
  assert.ok(builder.includes("id=\"cancel-rejection\"") && builder.includes("const paintRejection = async () =>"));
  assert.ok(builder.includes("t('Rejection e-mail scheduled')") && builder.includes("t('Rejection e-mail sent')"));
  const backend = read('backend.js');
  for (const name of ['listCompanyRejectionSettings', 'setCompanyRejectionEmail', 'listRejectionEmails', 'cancelRejectionEmails']) assert.ok(backend.includes(`    ${name},\n`), name + ' exported');
  assert.ok(backend.includes("client.rpc('set_company_rejection_email'") && backend.includes("client.rpc('cancel_rejection_emails'"));
});

test('rule 5 (2026-12-17): once the e-mail was sent for a job and address, coming back to Failed schedules nothing', () => {
  const sql = read('supabase/migrations/20261217110000_rejection_email_once.sql');
  assert.match(sql, /create or replace function public\.rejection_email_schedule\(p_workspace_id uuid, p_flow_id uuid, p_email text\)/);
  assert.match(sql, /r\.state = 'sent'\) then return; end if;/);
  assert.match(sql, /revoke all on function public\.rejection_email_schedule\(uuid, uuid, text\) from public, anon, authenticated;/);
});
