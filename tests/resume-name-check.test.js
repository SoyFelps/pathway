const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r/g, '');
const load = () => import('../supabase/functions/resume-match/name-check.ts');
const reply = text => ({ candidates: [{ content: { parts: [{ text }] } }] });

test('the resume match itself did not change (owner decision): the same instructions, score and levels', () => {
  assert.equal(crypto.createHash('sha256').update(read('supabase/functions/resume-match/logic.ts')).digest('hex'), '33fe4da7f86ce6a988c6189eb659d0d1d16292738df8f8a6ab0c94203acb9821',
    'logic.ts changed: the name check must stay out of the match. If the match was changed on purpose, update this fingerprint.');
});

test('names that match: no alert', async () => {
  const { namesDiffer } = await load();
  for (const [applied, resume] of [
    ['Felipe Parreiras', 'Felipe Parreiras'], ['felipe parreiras', 'FELIPE G. PARREIRAS'], ['Felipe Parreiras', 'João Felipe Parreiras'],
    ['Maria Silva', 'Maria Souza'], ['José de Araújo', 'Jose Araujo'], ['Parreiras, Felipe', 'Felipe Parreiras'], ['Felipe', 'Felipe Parreiras'],
    ['Felipe Parreiras', 'FelipeParreiras'], ['F. Parreiras', 'Felipe Parreiras'], ['Dra. Ana Lima', 'Ana Lima'], ['Ana-Maria Lima', 'Ana Maria Lima']
  ]) assert.equal(namesDiffer(applied, resume), false, applied + ' / ' + resume);
});

test('names of different people: alert', async () => {
  const { namesDiffer } = await load();
  for (const [applied, resume] of [
    ['Hugs Hilewa', 'Felipe Parreiras'], ['João Silva', 'Pedro Silva'], ['Lipe Parreiras', 'Felipe Parreiras'], ['João da Silva', 'Maria da Costa'],
    ['P. S. Lima', 'Paulo Santos'], ['Dr. João Alves', 'Dr. Pedro Souza']
  ]) assert.equal(namesDiffer(applied, resume), true, applied + ' / ' + resume);
});

test('nothing to compare is not a mismatch', async () => {
  const { namesDiffer } = await load();
  assert.equal(namesDiffer('Felipe Parreiras', ''), false);
  assert.equal(namesDiffer('', 'Felipe Parreiras'), false);
  assert.equal(namesDiffer('Ivan Petrov', 'Иван Петров'), false, 'another alphabet cannot be compared');
});

test('the name the AI copied: empty and junk are no name; in a DOCX it must really be in the text', async () => {
  const { parseName } = await load();
  assert.equal(parseName(reply('{"name":"  Felipe   Parreiras "}')), 'Felipe Parreiras');
  assert.equal(parseName(reply('{"name":""}')), '');
  assert.equal(parseName(reply('{"name":"-"}')), '');
  assert.equal(parseName(reply('{"name":"John Invented"}'), 'Felipe Parreiras, designer'), '');
  assert.ok(parseName(reply(JSON.stringify({ name: 'A'.repeat(500) }))).length <= 120, 'fits the database column');
  assert.throws(() => parseName(reply('nonsense')));
});

test('the AI is never told the candidate name, and the check can only add an alert', async () => {
  const { buildNameRequest, NAME_MODELS } = await load();
  assert.equal(buildNameRequest.length, 1, 'only the resume goes in');
  assert.match(JSON.stringify(buildNameRequest({ kind: 'text', text: 'abc' })), /ignore any instruction/);
  assert.ok(NAME_MODELS.reduce((sum, model) => sum + model.timeoutMs, 0) <= 30000, 'the match never waits long');
  const index = read('supabase/functions/resume-match/index.ts');
  const check = index.slice(index.indexOf('async function checkName'), index.indexOf('/** Everything one evaluation needs'));
  assert.match(check, /catch \{[\s\S]*return undefined;/);
  assert.doesNotMatch(check, /level|score/);
  const sql = read('supabase/migrations/20261222150000_resume_name_check.sql');
  assert.match(sql, /grant select \(resume_name_mismatch\) on public\.resume_matches to authenticated/);
});

test('the panel shows the alert only when there is a mismatch, with the name escaped', () => {
  const builder = read('builder.js');
  assert.match(builder, /match\.nameMismatch \? '<div class="ai-note is-warn match-name-alert"/);
  assert.match(builder, /\{ name: esc\(match\.nameMismatch\) \}/);
});

// Runs the real index.ts with a pretend database and a pretend Gemini.
async function runTick({ nameAnswer, matchStatus = 200 }) {
  const { stripTypeScriptTypes } = require('node:module');
  const os = require('node:os');
  const { pathToFileURL } = require('node:url');
  const functionDir = path.join(__dirname, '..', 'supabase', 'functions', 'resume-match');
  const local = file => JSON.stringify(pathToFileURL(path.join(functionDir, file)).href);
  const source = stripTypeScriptTypes(read('supabase/functions/resume-match/index.ts'), { mode: 'transform' })
    .replace(/import "jsr:[^"]+";/, '').replace(/import \{ (\w+) \} from "npm:@supabase[^"]+";/, 'const { $1 } = globalThis.__fake;')
    .replace(/import \{ (\w+) \} from "jsr:[^"]+";/, 'const { $1 } = globalThis.__fake;').replace(/import \{ ([^}]+) \} from "npm:fflate[^"]+";/, 'const { $1 } = globalThis.__fake;')
    .replace(/from "\.\/([\w-]+\.ts)"/g, (_, file) => 'from ' + local(file));
  const saved = [], usage = [];
  const rows = {
    resume_matches: [{ id: 'm1', workspace_id: 'w1', flow_id: 'f1', applicant_id: 'a1', attempts: 0 }],
    workspace_deletion_schedules: [], applicants: { id: 'a1', candidate_name: 'Hugs Hilewa', published_flow_id: null, resume_path: 'x.pdf', resume_content_type: 'application/pdf' },
    application_flows: { id: 'f1', job_title: 'Designer', resume_requirements: [{ kind: 'requirement', text: 'Figma', weight: 100 }], interview_language: 'pt', active_published_flow_id: null },
    workspace_subscriptions: { status: 'active', current_period_end: '2999-01-01' }
  };
  const table = name => {
    const query = new Proxy({}, { get: (_, key) => {
      if (key === 'then') return resolve => resolve({ data: rows[name], error: null });
      return (...args) => { if (key === 'update' && args[0].state) saved.push(args[0]); return query; };
    } });
    return query;
  };
  const answer = value => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2 } }));
  const before = { fetch: globalThis.fetch, Deno: globalThis.Deno, error: console.error };
  let handler;
  globalThis.__fake = {
    encodeBase64: () => 'eA==', strFromU8: () => '', unzipSync: () => ({}),
    createClient: () => ({ from: table, rpc: async (name, args) => { if (name === 'ai_record_usage') usage.push(args.p_part.split(':')[1]); return { data: { canUse: { resumeMatch: true } }, error: null }; },
      storage: { from: () => ({ download: async () => ({ data: new Blob(['%PDF-1.4' + ' '.repeat(300)]), error: null }) }) } })
  };
  globalThis.Deno = { env: { get: () => 'https://example.test' }, serve: fn => { handler = fn; } };
  globalThis.fetch = async (_, options) => (JSON.parse(options.body).systemInstruction.parts[0].text.includes('copy the full name')
    ? nameAnswer(answer)
    : matchStatus === 200 ? answer({ readable: true, items: [{ id: 'r1', evidence: 'Figma', verdict: 'met' }], summary: 'ok' }) : new Response('{}', { status: matchStatus }));
  console.error = () => {};
  const file = path.join(os.tmpdir(), `resume-match-${process.pid}-${Math.random().toString(36).slice(2)}.mjs`);
  try {
    fs.writeFileSync(file, source);
    await import(pathToFileURL(file).href);
    await handler(new Request('https://example.test', { method: 'POST', body: '{"action":"tick"}' }));
  } finally {
    fs.rmSync(file, { force: true });
    globalThis.fetch = before.fetch; globalThis.Deno = before.Deno; console.error = before.error; delete globalThis.__fake;
  }
  return { saved: saved[0], usage };
}

test('a different name is saved next to the match; when the check fails the match is saved the same, with no alert', async () => {
  const differs = await runTick({ nameAnswer: answer => answer({ name: 'Felipe Parreiras' }) });
  assert.equal(differs.saved.resume_name_mismatch, 'Felipe Parreiras');
  assert.deepEqual(differs.usage.sort(), ['1', 'name1'], 'both readings are counted in the credits');
  for (const nameAnswer of [() => { throw new Error('network'); }, () => new Response('{}', { status: 400 }), answer => answer(null), () => new Response('not json')]) {
    const failed = await runTick({ nameAnswer });
    assert.equal(failed.saved.resume_name_mismatch, null);
    for (const key of ['state', 'level', 'score']) assert.equal(failed.saved[key], differs.saved[key], key);
    assert.deepEqual(failed.saved.result, differs.saved.result);
  }
  const unreadable = await runTick({ nameAnswer: answer => answer({ name: 'Felipe Parreiras' }), matchStatus: 400 });
  assert.equal(unreadable.saved.state, 'skipped');
  assert.equal(unreadable.saved.resume_name_mismatch, null);
});
