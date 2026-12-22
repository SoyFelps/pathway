const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const window = { localStorage: { getItem: () => null, setItem() {} } };
const context = vm.createContext({ window, document: { documentElement: {} }, navigator: { languages: ['en-US'], language: 'en-US' }, Intl, crypto: globalThis.crypto, TextEncoder, TextDecoder });
for (const file of ['locales/pt-BR.js', 'locales/es.js', 'i18n.js', 'pathway.js', 'job-templates.js']) vm.runInContext(read(file), context, { filename: file });
const C = window.PathwayCore, T = window.PathwayJobTemplates;
const plainJson = value => JSON.parse(JSON.stringify(value));
const make = template => T.applyTo(C.createFlow('Acme', template.name, ''), template);

test('30 templates for Brazil and 12 for the United States, each with its own id', () => {
  assert.equal(T.TEMPLATES.filter(item => item.country === 'BR').length, 30);
  assert.equal(T.TEMPLATES.filter(item => item.country === 'US').length, 12);
  assert.equal(new Set(T.TEMPLATES.map(item => item.id)).size, 42);
  for (const item of T.TEMPLATES) {
    assert.ok(T.AREAS.includes(item.area), item.id);
    assert.equal(item.language, item.country === 'BR' ? 'pt' : 'en');
  }
});

test('every template makes a job that can be published as it is, with nothing on by itself', () => {
  for (const item of T.TEMPLATES) {
    const flow = make(item);
    assert.ok(C.flowIsUsable(flow), item.id);
    assert.doesNotThrow(() => C.normalizeFlow(flow), item.id);
    assert.equal(flow.publicationStatus, 'draft');
    assert.equal(flow.interviewLanguage, item.language);
    assert.equal(JSON.stringify(flow).includes('autoFail'), false, item.id);
    for (const key of ['cpf', 'ssn', 'passport', 'diversity', 'country']) assert.equal(flow.candidateInfoFields[key], false, item.id + ' ' + key);
    for (const key of item.fields) assert.ok(C.OPTIONAL_FIELDS.some(field => field.key === key), key);
    const spots = flow.nodes.map(node => node.x);
    assert.equal(new Set(spots).size, spots.length, item.id + ': one column per step, so cards never overlap');
  }
});

test('4 to 7 questions on the longest path, and every multiple choice has a way out', () => {
  for (const item of T.TEMPLATES) {
    const flow = make(item);
    const longest = id => { const node = flow.nodes.find(entry => entry.id === id); return (['candidateInfo', 'end'].includes(node.type) ? 0 : 1) + Math.max(0, ...flow.edges.filter(edge => edge.fromNodeId === id).map(edge => longest(edge.toNodeId))); };
    const count = longest(flow.nodes.find(node => node.type === 'candidateInfo').id);
    assert.ok(count >= 4 && count <= 7, item.id + ': ' + count);
    for (const { step } of T.questions(item)) {
      if (step.options) assert.equal(new Set(step.options).size, step.options.length, item.id);
      const languagesOrShifts = /idiomas|turnos|shifts/.test(step.label);
      if (step.type === 'multiChoice' && !languagesOrShifts) assert.match(step.options.at(-1), /^(Nenhum|None)/, item.id + ': ' + step.label);
    }
    assert.equal(item.interviewQuestions.length, 2, item.id);
    item.interviewQuestions.forEach(text => assert.ok(text.length >= 3 && text.length <= 300));
  }
});

test('no question about what an employer must not ask', () => {
  const forbidden = /\bidade\b|estado civil|casad|filhos|gr[aá]vid|gestante|religi|defici[eê]ncia|(?<!p)ra[cç]a|antecedente|nome sujo|serasa|\bCPF\b|how old|\byour age\b|married|children|pregnan|religio|disabilit|criminal record|arrest|felony|credit score|current salary|previous salary|citizen|nationality|social security/i;
  for (const item of T.TEMPLATES) for (const text of [...T.questions(item).map(entry => entry.step.label), ...item.interviewQuestions]) assert.doesNotMatch(text, forbidden, item.id);
  for (const item of T.TEMPLATES.filter(entry => entry.country === 'US')) {
    const labels = T.questions(item).map(entry => entry.step.label).join('\n');
    assert.doesNotMatch(labels, /salary/i, item.id);
    assert.match(labels, /legally authorized to work/, item.id);
  }
});

test('the lawyer template asks for the OAB number only to who has one, and the paths join again', () => {
  const flow = make(T.find('br-advogado'));
  const [info, oab, numberStep, areas] = flow.nodes;
  const next = (node, answer) => C.nextNode(flow, node, answer);
  assert.equal(next(info, null).id, oab.id);
  assert.match(oab.label, /OAB/);
  assert.equal(next(oab, 'Sim').id, numberStep.id);
  assert.equal(next(oab, 'Não').id, areas.id);
  assert.equal(next(numberStep, 'x').id, areas.id);
  assert.equal(numberStep.numericOnly, false, 'the state letters must be accepted');
});

test('the jobs made from a template do not share data with it', () => {
  const template = T.find('br-motorista'), before = plainJson(template);
  const flow = make(template);
  flow.nodes[1].options.push('X'); flow.interviewQuestions.push('X'); flow.nodes[2].label = 'X';
  assert.deepEqual(plainJson(template), before);
});

test('search ignores accents, finds other words for the job and respects country and area', () => {
  const ids = (...args) => [...T.search(...args)].map(item => item.id);
  assert.ok(ids('BR', '', 'medico').includes('br-medico'));
  assert.deepEqual(ids('BR', '', 'MOTOBOY'), ['br-entregador']);
  assert.ok(ids('BR', '', 'programador').includes('br-desenvolvedor'));
  assert.deepEqual(ids('US', '', 'motoboy'), []);
  assert.ok(ids('US', '', 'lawyer').includes('us-attorney'));
  assert.ok(ids('BR', 'health', '').every(id => T.find(id).area === 'health'));
  assert.equal(ids('BR', '', '').length, 30);
});

test('the screen offers both starts and the public copy never carries the template id', () => {
  const builder = read('builder.js'), backend = read('backend.js');
  assert.ok(builder.includes('id="new-job-template"') && builder.includes('id="new-job-blank"'));
  assert.ok(builder.includes('if (template) window.PathwayJobTemplates.applyTo(flow, template);'));
  const publish = backend.slice(backend.indexOf('async function publishFlow('), backend.indexOf("from('published_flows').insert"));
  assert.ok(publish.includes("delete flowData.templateId;"));
  const html = read('index.html');
  assert.ok(html.indexOf('job-templates.js') > html.indexOf('"pathway.js') && html.indexOf('job-templates.js') < html.indexOf('"builder.js'));
});
