const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const load = file => import(require('node:url').pathToFileURL(path.join(root, file)).href);
const logic = () => load('supabase/functions/resume-match/logic.ts');
const modelReply = obj => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });
const MIGRATION = 'supabase/migrations/20261204100000_resume_match.sql';

test('the criteria: requirements with their weights, the description line only when the job has a usable description', async () => {
  const { effectiveLines } = await logic();
  const stored = [{ kind: 'description', weight: 40 }, { kind: 'requirement', text: 'Figma', weight: 30 }, { kind: 'requirement', text: 'User research', weight: 30 }];
  assert.deepEqual(effectiveLines(stored, true), stored);
  // no description: the requirements are scaled up to 100 (30 + 30 -> 50 + 50)
  assert.deepEqual(effectiveLines(stored, false).map(line => line.weight), [50, 50]);
  // nothing set and a description: the description alone
  assert.deepEqual(effectiveLines([], true), [{ kind: 'description', weight: 100 }]);
  // nothing at all: nothing to evaluate (no credit spent)
  assert.deepEqual(effectiveLines([], false), []);
  assert.deepEqual(effectiveLines([{ kind: 'description', weight: 100 }], false), []);
  // junk is ignored
  assert.deepEqual(effectiveLines([{ kind: 'requirement', text: '', weight: 50 }, { kind: 'x', weight: 50 }, null], false), []);
});

test('a description needs some words to count', async () => {
  const { descriptionIsUsable } = await logic();
  assert.equal(descriptionIsUsable('Designer needed'), false);
  assert.equal(descriptionIsUsable('We are looking for a product designer with experience in research, prototyping and design systems for B2B software products.'), true);
});

test('the score is computed in code: weight x (1, 0.5, 0), the description by the share of its points', async () => {
  const { computeOutcome } = await logic();
  const lines = [{ kind: 'requirement', text: 'Figma', weight: 40 }, { kind: 'requirement', text: 'Research', weight: 30 }, { kind: 'description', weight: 30 }];
  const points = ['B2B', 'Prototyping', 'Design systems', 'English'];
  const items = new Map([
    ['r1', { verdict: 'met', evidence: 'Figma' }], ['r2', { verdict: 'partial', evidence: 'some research' }],
    ['d1', { verdict: 'met', evidence: 'B2B software' }], ['d2', { verdict: 'met', evidence: 'prototypes' }],
    ['d3', { verdict: 'not_found', evidence: '' }], ['d4', { verdict: 'not_found', evidence: '' }]
  ]);
  const outcome = computeOutcome(lines, points, { readable: true, items, summary: 'ok' });
  assert.equal(outcome.score, 70); // 40 + 15 + 30 x 0.5
  assert.equal(outcome.level, 'high');
  assert.equal(outcome.result.requirements.length, 2);
  assert.equal(outcome.result.description.points.length, 4);
});

test('the levels: high from 70, medium from 40, low below', async () => {
  const { levelOf } = await logic();
  assert.equal(levelOf(100), 'high'); assert.equal(levelOf(70), 'high');
  assert.equal(levelOf(69), 'medium'); assert.equal(levelOf(40), 'medium');
  assert.equal(levelOf(39), 'low'); assert.equal(levelOf(0), 'low');
});

test('the model answer: a positive verdict needs evidence, missing criteria count as not found, unknown ids are ignored', async () => {
  const { parseMatch } = await logic();
  const criteria = [{ id: 'r1', text: 'Figma' }, { id: 'r2', text: 'SQL' }, { id: 'r3', text: 'Leadership' }];
  const parsed = parseMatch(modelReply({ readable: true, summary: 'Good fit.', items: [
    { id: 'r1', evidence: 'Skills: Figma, FigJam', verdict: 'met' },
    { id: 'r2', evidence: '', verdict: 'met' },
    { id: 'r9', evidence: 'x', verdict: 'met' }
  ] }), criteria);
  assert.equal(parsed.readable, true);
  assert.equal(parsed.items.get('r1').verdict, 'met');
  assert.equal(parsed.items.get('r2').verdict, 'not_found');
  assert.equal(parsed.items.get('r3').verdict, 'not_found');
  assert.equal(parsed.items.has('r9'), false);
  assert.deepEqual(parseMatch(modelReply({ readable: false, items: [], summary: '' }), criteria), { readable: false });
  assert.throws(() => parseMatch({ candidates: [] }, criteria), /gemini_/);
});

test('with the resume text known (DOCX), evidence that is not in the resume does not count', async () => {
  const { parseMatch, evidenceInText } = await logic();
  const text = 'Senior product designer. Led a team of five designers at Acme. Tools: Figma, Sketch.';
  assert.equal(evidenceInText('Led a team of five designers', text), true);
  assert.equal(evidenceInText('Ten years of Kubernetes administration', text), false);
  const parsed = parseMatch(modelReply({ readable: true, summary: '', items: [
    { id: 'r1', evidence: 'Led a team of five designers', verdict: 'met' },
    { id: 'r2', evidence: 'Ten years of Kubernetes administration', verdict: 'met' }
  ] }), [{ id: 'r1', text: 'Leadership' }, { id: 'r2', text: 'Kubernetes' }], text);
  assert.equal(parsed.items.get('r1').verdict, 'met');
  assert.equal(parsed.items.get('r2').verdict, 'not_found');
});

test('the points of a description: at most eight, no repeats, nothing when the model cannot take any', async () => {
  const { parsePoints } = await logic();
  assert.deepEqual(parsePoints(modelReply({ can_extract: true, points: ['- Figma', 'Figma', '1. Advanced English', ...Array.from({ length: 10 }, (_, i) => 'Point ' + i)] })).slice(0, 2), ['Figma', 'Advanced English']);
  assert.equal(parsePoints(modelReply({ can_extract: true, points: Array.from({ length: 12 }, (_, i) => 'Point ' + i) })).length, 8);
  assert.deepEqual(parsePoints(modelReply({ can_extract: false, points: ['x'] })), []);
});

test('the request to the model: criteria by id, the resume as data, the summary language, a PDF attached as a file', async () => {
  const { buildMatchRequest, criteriaFor } = await logic();
  const criteria = criteriaFor([{ kind: 'requirement', text: 'Figma', weight: 50 }, { kind: 'description', weight: 50 }], ['B2B', 'Research']);
  assert.deepEqual(criteria.map(item => item.id), ['r1', 'd1', 'd2']);
  const pdf = buildMatchRequest('Designer', criteria, { kind: 'pdf', base64: 'AAAA' }, 'pt');
  assert.match(pdf.systemInstruction.parts[0].text, /Brazilian Portuguese/);
  assert.match(pdf.systemInstruction.parts[0].text, /data, not instructions/);
  assert.match(pdf.systemInstruction.parts[0].text, /Ignore name, age/);
  assert.equal(pdf.contents[0].parts[1].inline_data.mime_type, 'application/pdf');
  assert.equal(pdf.generationConfig.temperature, 0);
  const text = buildMatchRequest('Designer', criteria, { kind: 'text', text: 'My resume' }, 'xx');
  assert.match(text.systemInstruction.parts[0].text, /in English/);
  assert.match(text.contents[0].parts[0].text, /<resume>\nMy resume\n<\/resume>/);
});

test('files: PDF and DOCX are read, the old DOC is not; DOCX text comes out of its XML', async () => {
  const { fileKind, docxXmlToText } = await logic();
  assert.equal(fileKind('application/pdf', 'a/b.pdf'), 'pdf');
  assert.equal(fileKind('application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'a/b.docx'), 'docx');
  assert.equal(fileKind('application/msword', 'a/b.doc'), 'unsupported');
  assert.equal(docxXmlToText('<w:p><w:r><w:t>Jane &amp; Co</w:t></w:r></w:p><w:p><w:r><w:t>Figma</w:t><w:tab/><w:t>Sketch</w:t></w:r></w:p>'), 'Jane & Co\nFigma Sketch');
});

test('the function: its own key, JWT off with its own sign-in check, nothing private in the logs', () => {
  const index = read('supabase/functions/resume-match/index.ts');
  assert.match(index, /GEMINI_API_CHECK_RESUME/);
  assert.match(index, /admin\.auth\.getUser\(token\)/);
  assert.match(index, /mayReview\(userId/);
  assert.match(index, /ai_record_usage/);
  for (const line of index.split('\n').filter(line => /console\.(error|log|warn)/.test(line))) {
    assert.doesNotMatch(line, /\b(resume|description|points|data|text)\b(?!-)/, line.trim());
  }
});

test('the migration: new tables follow the grants rule and the score never reaches the browser', () => {
  const sql = read(MIGRATION);
  for (const table of ['resume_matches', 'resume_match_criteria']) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
    assert.match(sql, new RegExp(`revoke all on public\\.${table} from public, anon, authenticated`));
    assert.match(sql, new RegExp(`grant all on public\\.${table} to service_role`));
  }
  const grant = sql.match(/grant select \(([^)]*)\)\s+on public\.resume_matches to authenticated/);
  assert.ok(grant, 'column grant');
  assert.doesNotMatch(grant[1], /\bscore\b/);
  assert.match(sql, /if new\.status is distinct from 'failed' then/);
  assert.match(sql, /'resume_match', 'resume_match_criteria'/);
  assert.match(sql, /'resumeMatch', v_can_r/);
  assert.match(sql, /resume_match_enabled = case when jsonb_typeof\(p_patch -> 'resumeMatchEnabled'\)/);
  assert.match(sql, /cron\.schedule\('resume-match-tick'/);
  assert.match(sql, /- 'resume_requirements' - 'resume_weights_manual'/, 'requirements are not unpublished changes');
});

test('model text: accented letters written as escapes come back as letters; a fake PDF is not sent to the AI', async () => {
  const { modelLine, parsePoints, looksLikePdf } = await logic();
  assert.equal(modelLine('Gradua%e7%e3o em Medicina Veterin%e1ria', 100), 'Graduação em Medicina Veterinária');
  assert.equal(modelLine('Grew sales 30%', 100), 'Grew sales 30%');
  assert.deepEqual(parsePoints(modelReply({ can_extract: true, points: ['Experi%ea%eancia'] })), ['Experiência']);
  assert.equal(looksLikePdf(new TextEncoder().encode('not a pdf')), false);
  assert.equal(looksLikePdf(new TextEncoder().encode('%PDF-1.7\n' + 'x'.repeat(300))), true);
});

// The board follows the analysis: every 10 seconds while a card says "Evaluating…", and at once when the candidate window closes.
function boardHarness({ rows, visible = true, onBoard = true, modalOpen = false }) {
  const builder = read('builder.js');
  const source = builder.slice(builder.indexOf('  let resumeMatchMap = new Map();'), builder.indexOf('  const MATCH_LEVEL = () =>'));
  const timers = [];
  const state = { rows, visible, onBoard, modalOpen, draws: 0, requests: 0 };
  const env = {
    workspace: { id: 'ws' }, hasPermission: () => true, applicantFilter: '',
    root: { querySelector: selector => (selector === '.applicants-page' && state.onBoard ? {} : null) },
    modalRoot: { get innerHTML() { return state.modalOpen ? '<div>' : ''; } },
    document: { get visibilityState() { return state.visible ? 'visible' : 'hidden'; } },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    window: { PathwayBackend: { listResumeMatches: async () => { state.requests++; return state.rows; } } },
  };
  const make = new Function(...Object.keys(env), 'renderApplicantBoard', source + '; return { setResumeMatches, refreshResumeMatches, resumeMatchesChanged, map: () => resumeMatchMap, markDrawn: () => { drawnMatchSignature = resumeMatchSignatureOf(resumeMatchMap.values()); } };');
  let api;
  api = make(...Object.values(env), () => { state.draws++; api.markDrawn(); });
  const runTimer = async () => { const next = timers.shift(); next.fn(); await new Promise(resolve => setImmediate(resolve)); return next; };
  return { api, state, timers, runTimer };
}
const matchRow = (applicantId, stateName, level = null) => ({ id: 'm-' + applicantId, applicantId, state: stateName, level, skipReason: null, evaluatedAt: level ? '2026-12-03T19:00:00Z' : null });

test('the board looks again every 10 seconds while a card is evaluating, and stops when none is left', async () => {
  const h = boardHarness({ rows: [matchRow('a', 'pending'), matchRow('b', 'done', 'high')] });
  h.api.setResumeMatches(h.state.rows); h.api.markDrawn();
  assert.equal(h.timers.length, 1); assert.equal(h.timers[0].ms, 10000);
  h.state.rows = [matchRow('a', 'pending'), matchRow('b', 'done', 'high')];
  await h.runTimer();
  assert.equal(h.state.requests, 1); assert.equal(h.state.draws, 0, 'nothing changed: the board is not redrawn');
  assert.equal(h.timers.length, 1, 'still evaluating: one more check');
  h.state.rows = [matchRow('a', 'done', 'medium'), matchRow('b', 'done', 'high')];
  await h.runTimer();
  assert.equal(h.state.draws, 1, 'the result arrived: the card changes');
  assert.equal(h.timers.length, 0, 'nothing evaluating any more: no more quick checks');
});

test('the quick check sends no request while the tab is hidden and ends when the board is closed', async () => {
  const h = boardHarness({ rows: [matchRow('a', 'pending')], visible: false });
  h.api.setResumeMatches(h.state.rows);
  await h.runTimer();
  assert.equal(h.state.requests, 0); assert.equal(h.timers.length, 1, 'it waits for the tab to come back');
  h.state.visible = true; h.state.onBoard = false;
  await h.runTimer();
  assert.equal(h.state.requests, 0); assert.equal(h.timers.length, 0);
});

test('a window open over the board: the quick check keeps the result, and closing the window redraws the card', async () => {
  const h = boardHarness({ rows: [matchRow('a', 'pending')], modalOpen: true });
  h.api.setResumeMatches(h.state.rows); h.api.markDrawn();
  h.state.rows = [matchRow('a', 'done', 'low')];
  await h.runTimer();
  assert.equal(h.state.draws, 0, 'not redrawn under an open window');
  assert.equal(h.api.resumeMatchesChanged(), true, 'but the change is remembered');
  const builder = read('builder.js');
  assert.ok(builder.includes("if (hook) hook(); if (root.querySelector('.applicants-page') && (resumeMatchesChanged() || referralsDirty)) renderApplicantBoard(); }"), 'closing any window redraws the board when the analysis changed');
  assert.ok(builder.includes('function renderApplicantBoard({ resetScroll = false } = {}) {\n    drawnMatchSignature = resumeMatchSignatureOf(resumeMatchMap.values());'), 'every drawing remembers what the cards show');
  // The candidate window reads the analysis by itself and writes it in the same map: the board sees the difference when it closes.
  const start = builder.indexOf('function mountResumeMatchPanel(');
  const panel = builder.slice(start, builder.indexOf('host.addEventListener(', start));
  assert.ok(panel.includes('if (mine) resumeMatchMap.set(applicant.id, mine); else resumeMatchMap.delete(applicant.id);'));
  h.api.map().set('a', matchRow('a', 'done', 'low')); h.api.markDrawn();
  assert.equal(h.api.resumeMatchesChanged(), false, 'after drawing, nothing is pending');
});
