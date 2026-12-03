const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Owner, 2026-12-03: a filter of a page that narrows the results gets the primary border; "All jobs", "All responsibles"… (value '') do not.
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').split('\r\n').join('\n');
const builder = read('builder.js');
const css = read('styles.css');

test('the rule: is-filtering only when the value is not the "all" one', () => {
  const source = builder.slice(builder.indexOf('  function markFiltering('), builder.indexOf('\n', builder.indexOf('  function markFiltering(')));
  const markFiltering = new Function(source + '; return markFiltering;')();
  const field = () => { const classes = new Set(); return { classes, classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) } }; };
  const chosen = field(); markFiltering(chosen, 'job-1'); assert.equal(chosen.classes.has('is-filtering'), true);
  const all = field(); markFiltering(all, ''); assert.equal(all.classes.has('is-filtering'), false);
  markFiltering(chosen, ''); assert.equal(chosen.classes.has('is-filtering'), false, 'back to "all": the border goes back to normal');
  const none = field(); markFiltering(none, null); assert.equal(none.classes.has('is-filtering'), false);
  assert.doesNotThrow(() => markFiltering(null, 'x'));
});

test('every filter of the pages uses it: Applicants, Interviews, Dashboard and Reports', () => {
  for (const id of ['applicant-flow-filter', 'applicant-responsible-filter', 'iv-responsible-filter', 'iv-job-filter', 'iv-status-filter']) {
    const at = builder.indexOf("inputId: '" + id + "'");
    assert.ok(at > 0, id);
    assert.ok(builder.slice(at, builder.indexOf('}', at)).includes('filter: true'), id + ' is marked as a filter');
  }
  assert.ok(builder.includes("root.querySelectorAll('.flow-filters select').forEach(select => upgradeSelect(select, { filter: true }));"), 'Dashboard: company and responsible');
  assert.ok(builder.includes("upgradeSelect(root.querySelector('#report-company'), { filter: true });"), 'Reports: company');
  assert.ok(builder.includes('markFiltering(input, reportFlow); };') && builder.includes('      markFiltering(pickerInput, reportFlow);\n'), 'Reports: the job picker');
  assert.ok(builder.includes("filter: Boolean(options.filter) },"), 'a select made into our list passes the rule on');
  // Not filters: the time zone of a form, the sort and the form version of Reports, the job chosen on Diversity (there is no "all" there).
  assert.ok(builder.includes("upgradeSelect(field('iv-zone'), { search: true, empty: t('No time zones match') });"));
  assert.ok(builder.includes("upgradeSelect(content.querySelector('#rpt-jobs-sort'));"));
  assert.ok(builder.includes("upgradeSelect(select);\n    diversityData = null;"));
});

test('the look: the same primary border as the active advanced filter', () => {
  assert.match(css, /\.applicants-filter\.is-filtering\{border-color:var\(--green\)\}/);
  assert.match(css, /\.adv-filter\.is-active\{border-color:var\(--green\)\}/);
});
