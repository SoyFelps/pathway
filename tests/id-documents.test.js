const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(root, 'pathway.js'), 'utf8'), { window, localStorage: {}, document: {} });
const norm = window.PathwayCore.normalizeIdDocument;

test('CPF: accepts a real check digit, formats it, refuses wrong ones', () => {
  assert.equal(norm('cpf', '52998224725'), '529.982.247-25');
  assert.equal(norm('cpf', '529.982.247-25'), '529.982.247-25');
  assert.equal(norm('cpf', '529.982.247-24'), '');
  assert.equal(norm('cpf', '111.111.111-11'), '');
  assert.equal(norm('cpf', '1234'), '');
  assert.equal(norm('cpf', 'abc52998224725'), '');
});

test('SSN: nine digits with the real exclusions, formatted', () => {
  assert.equal(norm('ssn', '123456789'), '123-45-6789');
  assert.equal(norm('ssn', '123-45-6789'), '123-45-6789');
  for (const bad of ['000-12-3456', '666-12-3456', '900-12-3456', '123-00-4567', '123-45-0000', '12345678', '123-45-678a']) assert.equal(norm('ssn', bad), '', bad);
});

test('passport: 6 to 9 letters or digits, capitals, no spaces', () => {
  assert.equal(norm('passport', 'ab 123456-7'), 'AB1234567');
  assert.equal(norm('passport', '12345'), '');
  assert.equal(norm('passport', 'ABCDEFGHIJ'), '');
  assert.equal(norm('passport', 'AB12!456'), '');
});

test('the edge function applies the same rules and accepts the three new details', () => {
  const ts = fs.readFileSync(path.join(root, 'supabase/functions/applications/index.ts'), 'utf8');
  assert.match(ts, /new Set\(\["phone", "country", "city", "linkedin", "portfolio", "pronouns", "cpf", "ssn", "passport"\]\)/);
  const start = ts.indexOf('function normalizeIdDocument');
  const source = ts.slice(start, ts.indexOf('\n}\n', start) + 2).replace(/: (string|number)/g, '');
  const server = vm.runInNewContext('(' + source.replace('function normalizeIdDocument', 'function') + ')');
  const samples = [['cpf', '52998224725'], ['cpf', '529.982.247-24'], ['cpf', '11111111111'], ['ssn', '123-45-6789'], ['ssn', '666-12-3456'], ['ssn', '123450000'], ['passport', 'ab 123456-7'], ['passport', '123'], ['passport', 'AB12!456'], ['cpf', ''], ['other', 'x']];
  for (const [key, value] of samples) assert.equal(server(key, value), norm(key, value), key + ' ' + value);
});
