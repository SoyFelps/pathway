const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');

test('the dashboard no longer has the Workspace details button or its modal', () => {
  const builder = read('builder.js');
  assert.equal(builder.includes('workspace-details'), false);
  assert.equal(builder.includes('showWorkspaceDetails'), false);
  assert.ok(builder.includes('id="new-flow"'), 'the New flow button stays');
});

test('the dashboard has a search box and company and responsible filters above the flow grid', () => {
  const builder = read('builder.js');
  const markup = builder.slice(builder.indexOf('function flowFiltersHtml('), builder.indexOf('function flowCardHtml('));
  assert.ok(markup.includes('id="flow-search"') && markup.includes("placeholder=\"' + t('Search flows') + '\""));
  assert.ok(markup.includes('id="flow-company-filter"') && markup.includes('id="flow-responsible-filter"'));
  assert.ok(builder.includes('${flowFiltersHtml()}<section class="flow-grid" id="flow-grid">${flowCardsHtml()}</section>'), 'filters sit right above the grid');
  assert.ok(builder.includes("<option value=\"\">${t('All responsibles')}</option>") && builder.includes("['', t('All companies')]"));
});

test('filtering narrows the cards by title or company, by company, and by responsible (All means everyone)', () => {
  const builder = read('builder.js');
  const filter = builder.slice(builder.indexOf('function filteredFlows('), builder.indexOf('function flowCompanyFilterOptionsHtml('));
  assert.ok(filter.includes("((flow.jobTitle || '') + ' ' + (flow.companyName || '')).toLowerCase().includes(term)"));
  assert.ok(filter.includes('if (flowFilters.company === WORKSPACE_FILTER) { if (flow.companyId) return false; }'), 'jobs without a company are grouped under the workspace name');
  assert.ok(filter.includes('flow.companyId !== flowFilters.company'));
  assert.ok(filter.includes('if (ids.length && !ids.includes(flowFilters.responsible)) return false;'), 'a job set to All appears for every responsible person');
});

test('typing in the search box repaints only the grid, and an empty result offers to clear the filters', () => {
  const builder = read('builder.js');
  assert.ok(builder.includes("flowFilters.search = event.target.value; paintFlowGrid();"));
  assert.ok(builder.includes("grid.innerHTML = flowCardsHtml();\n    bindFlowCards();"), 'cards are re-bound after the grid is repainted');
  assert.ok(builder.includes('No flows match these filters.') && builder.includes('id="flow-clear-filters"'));
  assert.ok(builder.includes("flowFilters = { search: '', company: '', responsible: '' };\n    if (!frozenAt) startNotifications();"), 'filters reset on sign-in');
});

test('the clear (x) button of search fields is drawn in the app red, not the browser default blue', () => {
  const css = read('styles.css');
  const rule = css.slice(css.indexOf('input[type="search"]::-webkit-search-cancel-button{'));
  assert.ok(rule.includes('-webkit-appearance:none') && rule.includes('background:var(--red)'));
  assert.ok(rule.includes('mask:url("data:image/svg+xml'), 'the x shape comes from a mask, so the colour is the red token');
});

test('select fields draw their own vector arrow with space from the right border', () => {
  const css = read('styles.css');
  const rule = css.slice(css.indexOf('select.select-input,select.applicants-filter,select.applicant-status-select{-webkit-appearance:none')).split('}')[0];
  assert.ok(rule.includes('padding-right:38px'), 'room for the arrow, and long option text never runs under it');
  assert.ok(rule.includes('background-position:right 16px center') && rule.includes('background-size:12px 8px'), 'fixed size and fixed distance from the border: no fractional positions');
  assert.ok(rule.includes('background-image:url("data:image/svg+xml,%3Csvg'), 'the arrow is a real inline SVG image (a missing data: prefix makes it disappear)');
  assert.equal(rule.includes('gradient'), false, 'a real vector arrow, not the jagged two-gradient trick');
});

test('the arrow colour stays equal to the --text-subtle token (a data-URI image cannot read the variable)', () => {
  const css = read('styles.css');
  const token = css.match(/--text-subtle:(#[0-9a-fA-F]{6})/)[1].slice(1);
  assert.ok(css.includes("stroke=%27%23" + token + "%27"), 'update the arrow stroke in the select rule when --text-subtle changes');
});

test('the Applicants page has a Responsible filter that keeps the candidates of that person\'s jobs', () => {
  const builder = fs.readFileSync(path.join(__dirname, '..', 'builder.js'), 'utf8');
  assert.ok(builder.includes('id="applicant-responsible-filter"'), 'field beside the job filter');
  assert.ok(builder.includes("hasPermission('flows') ? `<div class=\"job-combobox\"><input id=\"applicant-responsible-filter\""), 'only shown when the jobs\' responsible lists are known');
  assert.equal(builder.includes('<select id="applicant-responsible-filter"'), false, 'the same list as the job filter, not the browser\'s own menu');
  assert.ok(builder.includes('function mountApplicantResponsibleCombobox(scope, onPick)') && builder.includes('function mountApplicantCombobox(scope, cfg, onPick)'), 'both filters share one list component');
  assert.ok(builder.includes('return !ids.length || ids.includes(userId);'), 'a job set to All counts for everyone, like on the Dashboard');
  assert.ok(builder.includes('applicantFlowHasResponsible(applicant.flow_id)'), 'the board is narrowed by the responsible of each candidate\'s job');
  assert.ok(builder.includes("applicantSearch = ''; applicantResponsible = '';"), 'reset on sign-in');
});

test('the Applicants page has an advanced filter: a button with the filter count and a clear cross, combinable rows of type + values', () => {
  const builder = read('builder.js');
  const start = builder.indexOf('// ---- Advanced filter of the Applicants page');
  const block = builder.slice(start, builder.indexOf('// Job filter of the Applicants page:'));
  assert.ok(start > 0 && block.includes("id=\"applicant-advanced-open\"") && block.includes('id="applicant-advanced-clear"'), 'button and clear cross');
  assert.ok(block.includes('tn(\'{count} filter applied\', \'{count} filters applied\', count)'), 'the button tells how many filters are applied');
  for (const type of ['job', 'responsible', 'stage', 'ai', 'date', 'applications', 'country', 'rejection']) assert.ok(block.includes("case '" + type + "':"), type + ' filter type');
  assert.ok(block.includes('applicantAdvanced.every(row => advMatchGroup(group, row))'), 'different rows must all match');
  assert.ok(block.includes('row.values.some('), 'values inside a row are alternatives');
  assert.ok(block.includes("if (hasPermission('flows')) types.push('responsible')"), 'responsible needs the job flows');
  assert.ok(builder.includes('advancedMatch(group) && ('), 'the board uses it');
  assert.ok(builder.includes('bindAdvancedFilter();\n    root.querySelector(\'#applicant-select-toggle\')'), 'button mounted with the toolbar');
  assert.ok(builder.includes("applicantResponsible = ''; applicantAdvanced = [];"), 'cleared on sign-in');
});

test('the candidate panel has a Logs tab: applications, stage moves with who made them, and the AI interview, newest first', () => {
  const builder = read('builder.js');
  const backend = read('backend.js');
  assert.ok(builder.includes('data-right-tab="logs"') && builder.includes('data-right-pane="logs"'), 'tab and pane');
  assert.ok(builder.includes('async function mountApplicantLogs(host, group)'));
  assert.ok(builder.includes('events.sort((a, b) => time(b) - time(a));'), 'newest first');
  assert.ok(builder.includes("const key = [entry.changedAt, entry.kind, entry.from, entry.to].join('|');"), 'one move of a candidate with several applications is shown once');
  assert.ok(backend.includes("select('id,applicant_id,from_status,to_status,kind,changed_at,changed_by')") && backend.includes('listApplicantHistory,'));
  const migration = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261108120000_stage_history_changed_by.sql'), 'utf8');
  assert.ok(migration.includes('add column changed_by uuid references auth.users (id) on delete set null') && migration.includes("'moved', auth.uid()"), 'the database records who moved the candidate');
});

test('the Applicants board has a select mode: pick cards or whole columns, then move or delete them together', () => {
  const builder = read('builder.js');
  assert.ok(builder.includes('id="applicant-select-toggle"') && builder.includes('function setSelectMode(on)'), 'toggle button');
  assert.ok(builder.includes("if (selectMode) toggleCandidate(card, event, content); else showApplicantDetails(card.dataset.applicant);"), 'in select mode a click picks the card instead of opening it');
  assert.ok(builder.includes("if (selectMode) { event.preventDefault(); return; }"), 'no dragging in select mode');
  assert.ok(builder.includes('data-select-column=') && builder.includes("event.shiftKey && lastPickedKey"), 'column checkbox and Shift range');
  assert.ok(builder.includes('selectedCandidates.clear(); lastPickedKey = \'\'; } // another job, search or filter'), 'the selection starts again when the visible cards change');
  assert.ok(builder.includes('const selectedGroups = () => boardVisibleGroups.filter('), 'only cards that are on the board can be acted on');
  assert.ok(builder.includes("(status === 'failed' || status === 'ai_interview') && !(await confirmBulkMove("), 'moving into Failed or AI Interview asks first');
  assert.ok(builder.includes('const AI_INVITES_PER_MINUTE = 60;'), 'AI invitations are queued by the worker (10 every 10 seconds)');
  assert.ok(builder.includes("if (moved.length && status !== 'ai_interview') offerUndoMove("), 'undo for moves, not for AI Interview');
  assert.ok(builder.includes('count > BULK_TYPE_TO_CONFIRM') && builder.includes('Array.from({ length: BULK_DELETE_WORKERS }, worker)'), 'delete asks to type the number for big batches and runs a few at a time');
  const worker = fs.readFileSync(path.join(__dirname, '..', 'supabase/functions/ai-interview-webhook/logic.ts'), 'utf8');
  assert.ok(worker.includes('export const TICK_BATCH = 10;'), 'the queue the confirmation text describes (10 invitations per 10-second tick)');
});

test('"Clear selection" in the action bar also leaves select mode', () => {
  assert.ok(read('builder.js').includes("bar.querySelector('#select-clear').addEventListener('click', () => setSelectMode(false));"));
});
