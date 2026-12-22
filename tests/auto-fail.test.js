const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');

function loadCore() {
  const sandbox = { window: {}, localStorage: { getItem: () => null, setItem() {} }, document: {} };
  new Function('window', 'localStorage', 'document', read('pathway.js'))(sandbox.window, sandbox.localStorage, sandbox.document);
  return sandbox.window.PathwayCore;
}

test('the final step has no Result: it is a fixed ending, and the old "Not a match this time" choice is gone from the editor', () => {
  const builder = read('builder.js');
  assert.equal(builder.includes('end-subtype'), false, 'no Result select');
  const withoutOldReasons = builder.slice(0, builder.indexOf('function autoFailReasonText(')) + builder.slice(builder.indexOf('const REPORT_STEP_MIN_SAMPLE'));
  assert.equal(withoutOldReasons.includes('Not a match this time'), false, 'the polite-disqualification choice is not offered any more (old reasons are only translated for display)');
  assert.equal(builder.includes('Polite disqualification'), false);
  assert.equal(builder.includes('End screen'), false);
  assert.match(builder, /<label for="end-title">\$\{t\('Completion title'\)\}<\/label><input class="text-input locked-input" id="end-title" value="\$\{esc\(t\(C\.END_LABEL\)\)\}" disabled readonly/, 'the title is shown but locked');
  assert.equal(/<input[^>]*id="node-label"[^>]*>/.test(builder.slice(builder.indexOf("selected.type === 'end'"), builder.indexOf("selected.type === 'end'") + 1200)), false, 'the end step has no editable title field');
  assert.match(builder, /Candidates who reach it are saved in New, unless an Auto-fail answer on the way sends them to Failed/);
  assert.match(builder, /detail = `<div class="node-detail">\$\{t\('Application confirmation'\)\}<\/div>`;/, 'the card always says it is the confirmation');
});

test('older jobs get the fixed ending when they are opened (in memory) and when they are published; new end steps start fixed', () => {
  const builder = read('builder.js');
  assert.match(builder, /currentId = id; C\.lockEndSteps\(currentFlow\(\)\);/, 'when a job is opened');
  assert.match(builder, /const flow = currentFlow\(\);\n\s+C\.lockEndSteps\(flow\);\n\s+try \{ C\.normalizeFlow\(flow\);/, 'before the first publication');
  assert.match(builder, /publishingFlows\.has\(flow\)\) return;\n\s+C\.lockEndSteps\(flow\);/, 'before publishing changes');
  assert.equal(builder.includes('function lockEndSteps'), false, 'the rule lives in pathway.js, where it is tested');
  const opened = builder.slice(builder.indexOf('function openFlow(id)'), builder.indexOf('function renderEditor()'));
  assert.equal(/\bsave\(\)/.test(opened), false, 'opening a job does not save it, so it never creates an "unpublished changes" notice');
});

test('the normalizer forces the fixed ending on every end step, whatever an older job carried', () => {
  const vm = require('node:vm');
  const sandbox = { window: {}, localStorage: { getItem() { return null; }, setItem() {} }, console };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'pathway.js'), 'utf8'), sandbox);
  const Core = sandbox.window.PathwayCore;
  assert.equal(Core.END_LABEL, 'Application received');
  assert.deepEqual({ label: Core.createNode('end', 0, 0).label, subtype: Core.createNode('end', 0, 0).subtype }, { label: 'Application received', subtype: 'submitted' });
  const flow = JSON.parse(JSON.stringify(Core.createSampleFlow()));
  const ends = flow.nodes.filter(node => node.type === 'end');
  assert.ok(ends.length >= 1);
  ends[0].label = 'The end LOL'; ends[0].subtype = 'disqualified';
  if (ends[1]) { ends[1].label = ''; ends[1].subtype = 'submitted'; }
  const normalized = Core.normalizeFlow(flow);
  for (const node of normalized.nodes.filter(item => item.type === 'end')) {
    assert.equal(node.label, 'Application received');
    assert.equal(node.subtype, 'submitted');
  }
  assert.equal(Core.createSampleFlow().nodes.some(node => node.type === 'end' && node.label !== 'Application received'), false, 'the sample job uses the fixed title too');
});

test('choice questions can mark options as auto-fail, and a number question can set a minimum', () => {
  const builder = read('builder.js');
  const inspector = builder.slice(builder.indexOf('function drawInspector()'), builder.indexOf('function updateNodeLabel('));
  assert.ok(inspector.includes('class="option-autofail"') && inspector.includes("<span>${t('Auto-fail')}</span>"), 'every option row has an Auto-fail box');
  assert.ok(inspector.includes('Auto-fail if below') && inspector.includes('id="autofail-value"') && inspector.includes('id="autofail-mode"'), 'one number field, with the choice below / above');
  assert.ok(inspector.includes("selected.type === 'shortText' && selected.numericOnly ? `<div class=\"field-group autofail-below\">"), 'the number rule only shows when Numbers only is on');
  assert.ok(inspector.includes('delete selected.autoFailBelow'), 'turning Numbers only off removes the rule');
  assert.ok(inspector.includes('does not need to connect to an ending'), 'the option can keep following the normal path');
});

test('renaming or removing an option keeps its auto-fail flag in step', () => {
  const builder = read('builder.js');
  assert.ok(builder.includes('node.autoFailOptions = node.autoFailOptions.map(option => option === old ? value : option);'));
  assert.ok(builder.includes('node.autoFailOptions = node.autoFailOptions.filter(option => option !== removed);'));
});

test('only well-formed auto-fail rules survive normalization', () => {
  const C = loadCore();
  const flow = C.createFlow('Acme', 'Designer', 'desc');
  const info = flow.nodes.find(node => node.type === 'candidateInfo');
  const end = flow.nodes.find(node => node.type === 'end');
  const single = { id: 's1', type: 'singleChoice', x: 0, y: 0, label: 'Q', options: ['Yes', 'No'], autoFailOptions: ['No', 'Maybe', 'No'], autoFailBelow: 3 };
  const multi = { id: 'm1', type: 'multiChoice', x: 0, y: 0, label: 'Q', options: ['A', 'B'], autoFailOptions: [] };
  const numeric = { id: 'n1', type: 'shortText', x: 0, y: 0, label: 'Years', numericOnly: true, autoFailBelow: '4', options: [], autoFailOptions: ['x'] };
  const plain = { id: 't1', type: 'shortText', x: 0, y: 0, label: 'Free', numericOnly: false, autoFailBelow: 4, options: [] };
  flow.nodes = [info, single, multi, numeric, plain, end];
  flow.edges = [
    { id: 'e1', fromNodeId: info.id, toNodeId: 's1' },
    { id: 'e2', fromNodeId: 's1', toNodeId: 'm1', optionValue: 'Yes' },
    { id: 'e3', fromNodeId: 's1', toNodeId: 'm1', optionValue: 'No' },
    { id: 'e4', fromNodeId: 'm1', toNodeId: 'n1' },
    { id: 'e5', fromNodeId: 'n1', toNodeId: 't1' },
    { id: 'e6', fromNodeId: 't1', toNodeId: end.id }
  ];
  const normalized = C.normalizeFlow(flow);
  const byId = Object.fromEntries(normalized.nodes.map(node => [node.id, node]));
  assert.deepEqual(byId.s1.autoFailOptions, ['No'], 'unknown options and duplicates are dropped');
  assert.equal('autoFailBelow' in byId.s1, false);
  assert.equal('autoFailOptions' in byId.m1, false, 'an empty list is removed');
  assert.equal(byId.n1.autoFailBelow, 4);
  assert.equal('autoFailOptions' in byId.n1, false);
  assert.equal('autoFailBelow' in byId.t1, false, 'a free-text answer cannot have a minimum');
});

test('the public copy of a job never contains the auto-fail rules, and the server applies them', () => {
  const sql = read('supabase/migrations/20261019190000_auto_fail.sql');
  assert.ok(sql.includes("(n.node - 'autoFailOptions') - 'autoFailBelow'"), 'both keys are removed from every node');
  assert.ok(sql.includes('and public.workspace_has_active_subscription(pf.workspace_id)') && sql.includes("f.publication_status = 'published'"), 'the same checks as before');
  assert.ok(sql.includes('add column auto_fail_reason text check'));
  assert.equal(/grant|revoke/.test(sql.replace(/^--.*$/gm, '')), false, 'create or replace keeps the existing grants');
  const fn = read('supabase/functions/applications/index.ts');
  assert.ok(fn.includes('current.autoFailOptions') && fn.includes('current.autoFailBelow'));
  assert.ok(fn.includes('outcomeStatus: autoFailReasons.length ? "failed" : "new"'), 'any rule, or a "Not a match this time" result, means Failed');
  assert.ok(fn.includes('Number((answer as string).trim()) < (current.autoFailBelow as number)'), 'strictly below the minimum fails');
  assert.ok(fn.includes('auto_fail_reason: inheritedStatus ? null : normalized.autoFailReason'), 'a repeat application inherits the stage and has no reason of its own');
  assert.equal(/return response\(req, 200, \{[^}]*autoFail/.test(fn), false, 'the visitor is never told');
});

test('the hiring team sees why a candidate was moved to Failed', () => {
  const builder = read('builder.js'), backend = read('backend.js');
  assert.ok(backend.includes('privacy_acknowledged_at,auto_fail_reason'));
  assert.ok(builder.includes("group.status === 'failed' ? (group.items.find(item => item.auto_fail_reason) || {}).auto_fail_reason"));
  assert.ok(builder.includes('Moved to Failed automatically:'));
});

test('the legal page explains answer-based auto-fail and keeps human responsibility with the employer', () => {
  const html = read('legal.html');
  assert.ok(html.includes('when an answer is marked “auto-fail” or a number is below a minimum you set'));
  assert.equal(html.includes('does not send automatic rejection messages'), false, 'the rejection e-mail exists since 2026-12-17');
  assert.ok(html.includes('automatically place an application in a “Failed” list'));
  assert.ok(html.includes('LGPD art. 20 and GDPR art. 22'));
  assert.ok(html.includes('Version 2026-12-22-v18'));
});

test('an older job whose "Not a match this time" ending hung on an answer keeps rejecting: the rejection moves to Auto-fail on that answer', () => {
  const Core = loadCore();
  const flow = {
    id: 'f', jobTitle: 'Designer', companyName: 'Acme', candidateInfoFields: {},
    nodes: [
      { id: 'info', type: 'candidateInfo', label: 'Your details', options: [] },
      { id: 'q1', type: 'singleChoice', label: 'Portfolio?', options: ['Yes', 'No'] },
      { id: 'q2', type: 'singleChoice', label: 'Tools?', options: ['Figma', 'Other'], autoFailOptions: ['Other'] },
      { id: 'endOk', type: 'end', label: 'Thanks!', subtype: 'submitted', options: [] },
      { id: 'endNo', type: 'end', label: 'Not a match this time', subtype: 'disqualified', options: [] }
    ],
    edges: [
      { id: 'e0', fromNodeId: 'info', toNodeId: 'q1' },
      { id: 'e1', fromNodeId: 'q1', toNodeId: 'q2', optionValue: 'Yes' },
      { id: 'e2', fromNodeId: 'q1', toNodeId: 'endNo', optionValue: 'No' },
      { id: 'e3', fromNodeId: 'q2', toNodeId: 'endOk', optionValue: 'Figma' },
      { id: 'e4', fromNodeId: 'q2', toNodeId: 'endOk', optionValue: 'Other' }
    ]
  };
  assert.equal(Core.lockEndSteps(flow), true, 'something changed');
  const q1 = flow.nodes.find(node => node.id === 'q1');
  assert.deepEqual(Array.from(q1.autoFailOptions), ['No'], 'the answer that led to the rejecting ending now auto-fails');
  assert.deepEqual(Array.from(flow.nodes.find(node => node.id === 'q2').autoFailOptions), ['Other'], 'other rules are untouched');
  for (const end of flow.nodes.filter(node => node.type === 'end')) {
    assert.equal(end.label, 'Application received');
    assert.equal(end.subtype, 'submitted');
  }
  // the journey is still valid and the rule survives the normalizer
  const normalized = Core.normalizeFlow(flow);
  assert.deepEqual(Array.from(normalized.nodes.find(node => node.id === 'q1').autoFailOptions), ['No']);
  // running it again changes nothing
  assert.equal(Core.lockEndSteps(flow), false);
  assert.deepEqual(Array.from(q1.autoFailOptions), ['No']);
});

test('lockEndSteps leaves a job without old endings alone, and never adds a rule for an ending that was already normal', () => {
  const Core = loadCore();
  const flow = JSON.parse(JSON.stringify(Core.createSampleFlow()));
  const before = JSON.stringify(flow);
  assert.equal(Core.lockEndSteps(flow), false);
  assert.equal(JSON.stringify(flow), before);
  assert.equal(Core.lockEndSteps(null), false);
});
