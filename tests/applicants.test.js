const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('applicant rows are never directly writable by anon or authenticated clients', () => {
  const migration = read('supabase/migrations/20260926183321_applicants_private_resumes_and_statuses.sql');
  assert.match(migration, /alter table public\.applicants enable row level security/i);
  assert.match(migration, /revoke all on public\.applicants from anon, authenticated/i);
  assert.match(migration, /grant select on public\.applicants to authenticated/i);
  assert.match(migration, /grant update \(status\) on public\.applicants to authenticated/i);
  assert.match(migration, /workspace owners can read applicants/i);
  assert.match(migration, /workspace owners can update applicant status/i);
  assert.doesNotMatch(migration, /grant\s+insert\s+on\s+public\.applicants\s+to\s+anon/i);
});

test('resume bucket is private, file-limited, and supports only PDF, DOC, DOCX', () => {
  const migration = read('supabase/migrations/20260926183321_applicants_private_resumes_and_statuses.sql');
  assert.match(migration, /'applicant-resumes',[\s\S]*?false,[\s\S]*?10485760/);
  assert.match(migration, /application\/pdf/);
  assert.match(migration, /application\/msword/);
  assert.match(migration, /application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document/);
  assert.match(migration, /workspace owners can view applicant resumes/i);
  assert.match(read('supabase/migrations/20260926183731_allow_workspace_resume_cleanup.sql'), /workspace owners can delete applicant resumes/i);
});

test('applicant board filters by workspace and optional flow and validates stage updates', () => {
  const backend = read('backend.js');
  assert.match(backend, /from\('applicants'\)[\s\S]*?eq\('workspace_id', workspaceId\)/);
  assert.match(backend, /if \(flowId\) query = query\.eq\('flow_id', flowId\)/);
  assert.match(backend, /new Set\(\['failed', 'new', 'screening', 'team_fit', 'behavioral', 'skill_fit', 'ai_interview', 'interview', 'promising', 'offer', 'withdrawn', 'hired'\]\)/);
  assert.match(backend, /update\(\{ status \}\)/);
});

test('workspace UI includes search, flow filter, standard and fit Kanban stages, card drag/drop, and detail review', () => {
  const builder = read('builder.js');
  for (const text of ['Dashboard', 'Applicants', 'applicant-flow-filter', 'applicant-search', 'new', 'failed', 'screening', 'interview', 'promising', 'offer', 'withdrawn', 'hired', 'team_fit', 'skill_fit', 'ai_interview', 'AI Interview', 'Culture Fit', 'Skill Fit', 'dragstart', "dataTransfer.getData('text/plain')", 'showApplicantDetails', 'applicant-status-select', 'Preview resume', 'Download resume', 'applicant-review-layout', 'applicant-review-left', 'applicant-review-right', 'applicant-resume-preview', 'applicant-resume-frame']) {
    assert.ok(builder.includes(text), `missing expected applicants UI fragment: ${text}`);
  }
});

test('stages have one fixed order: Failed, New, Screening, Team Fit, Skill Fit, Interview, Promising, Offer, Withdrawn, Hired', () => {
  const builder = read('builder.js');
  const stages = builder.match(/const standardApplicantStages = \[([\s\S]*?)\n  \];/)?.[1];
  assert.ok(stages, 'applicant stage list exists');
  const order = ['failed', 'new', 'screening', 'team_fit', 'behavioral', 'skill_fit', 'ai_interview', 'interview', 'promising', 'offer', 'withdrawn', 'hired'].map(key => stages.indexOf(`key: '${key}'`));
  assert.ok(order.every(index => index >= 0));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test('Failed column is collapsed by default, opens on demand, and can clear failed applicants', () => {
  const builder = read('builder.js');
  const backend = read('backend.js');
  const styles = read('styles.css');
  assert.match(builder, /let failedColumnOpen = false;/);
  assert.match(builder, /data-failed-toggle/);
  assert.match(builder, /Drag here/);
  assert.match(builder, /Clear all failed/);
  assert.ok(builder.includes('deleteFailedApplicants(applicantFilter)'));
  assert.match(backend, /action: 'deleteFailedApplicants'/);
  assert.ok(styles.includes('.kanban-board.failed-board{grid-template-columns:132px'));
});

test('a Customize button opens a modal that turns stages on and off; Failed, New and occupied stages stay on', () => {
  const builder = read('builder.js');
  const migration = read('supabase/migrations/20261020120000_applicant_stage_reformulation.sql');
  const templateStart = builder.indexOf('async function renderApplicants()');
  const templateEnd = builder.indexOf('function formatPlanDate()', templateStart);
  const template = builder.slice(templateStart, templateEnd);
  assert.ok(template.indexOf('id="customize-stages"') > template.indexOf('id="refresh-applicants"') && template.indexOf('id="customize-stages"') < template.indexOf('id="applicants-content"'));
  assert.equal(builder.includes('applicant-fit-stage-'), false, 'the old Team Fit / Skill Fit checkboxes are gone');
  assert.match(builder, /\{ key: 'failed', label: 'Failed', color: 'stage-failed', locked: true \}/);
  assert.match(builder, /\{ key: 'new', label: 'New', color: 'stage-new', locked: true \}/);
  assert.match(builder, /applicantStageEnabled\(stage\) \|\| applicantHasStage\(stage\.key\)/);
  assert.match(builder, /function openCustomizeStages\(/);
  assert.match(builder, /const locked = stage\.locked \|\| occupied;/);
  assert.match(builder, /This column contains applicants\. Move them to another stage before disabling it\./);
  assert.match(builder, /if \(!event\.target\.checked && applicantHasStage\(stageKey\)\)/);
  assert.match(migration, /update public\.applicants set status = 'offer' where status = 'approved'/);
  assert.match(migration, /check \(status in \('failed', 'new', 'screening', 'team_fit', 'skill_fit', 'interview', 'promising', 'offer', 'withdrawn', 'hired'\)\)/);
  assert.match(migration, /public\.workspace_user_has_permission\(workspace_id, 'applicants'\)/);
  assert.match(read('styles.css'), /\.stage-option\.is-locked\{cursor:not-allowed\}/);
  assert.match(read('index.html'), /builder\.js\?v=mw3-20261208b/);
});

test('Applicants uses a people icon in navigation and its empty state', () => {
  const builder = read('builder.js');
  assert.match(builder, /applicants: '<svg[\s\S]*?<circle cx="12" cy="8"/);
  assert.match(builder, /data-route="applicants"[\s\S]*?\$\{ICONS\.applicants\}/);
  assert.match(builder, /class="applicant-empty-icon"[\s\S]*?\$\{ICONS\.applicants\}/);
  assert.doesNotMatch(builder, /♧/);
});

test('public application endpoint validates the active snapshot, branch answers, privacy notice, file type, size, and rate limit', () => {
  const edge = read('supabase/functions/applications/index.ts');
  for (const text of ['loadActiveFlow', 'active_published_flow_id', 'validateApplicantSubmission', 'privacyAcknowledged', 'MAX_RESUME_BYTES', 'consume_applicant_submission_limit', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']) {
    assert.ok(edge.includes(text), `missing intake protection: ${text}`);
  }
  assert.match(edge, /const NOTICE_VERSION = "2026-10-01-v1"/);
  assert.match(edge, /current\.subtype === "disqualified"\) autoFailReasons\.push/);
  assert.match(edge, /outcomeStatus:\s*autoFailReasons\.length \? "failed" : "new"/);
  assert.match(edge, /published_flow_id:\s*active\.publication\.id/);
  assert.match(read('supabase/migrations/20260926185250_enforce_active_publication_on_applicant_insert.sql'), /applicants_require_active_publication/);
});

test('public endpoint does not expose a pending-upload or applicant insert path to the browser', () => {
  const edge = read('supabase/functions/applications/index.ts');
  const backend = read('backend.js');
  assert.match(edge, /admin\.storage\.from\(BUCKET\)\.upload\(resumePath, file/);
  assert.match(edge, /admin\.from\("applicants"\)\.insert\(/);
  assert.doesNotMatch(edge, /createSignedUploadUrl|pending_applicant_submissions/);
  assert.doesNotMatch(backend, /from\('applicants'\)\.insert\(/);
  assert.match(backend, /form\.set\('privacyAcknowledged'/);
  assert.match(backend, /form\.set\('resume', resume, resume\.name\)/);
});

test('flow deletion is authenticated, pauses intake, removes private files, then cascades application records', () => {
  const edge = read('supabase/functions/applications/index.ts');
  const deleteStart = edge.indexOf('async function deleteFlowForOwner');
  const deleteEnd = edge.indexOf('\nDeno.serve', deleteStart);
  const deletion = edge.slice(deleteStart, deleteEnd);
  assert.match(deletion, /admin\.auth\.getUser\(bearer\)/);
  assert.match(deletion, /publication_status: "draft", active_published_flow_id: null/);
  assert.ok(deletion.indexOf('.remove(paths.slice') < deletion.indexOf('.delete().eq("id", flowId)'));
  assert.ok(read('builder.js').includes("<strong>${t('Permanent deletion.')}</strong> ${t('Removing this job also deletes every application and private resume submitted to it. This cannot be undone.')}"));
});

test('Applicants-only members receive job labels without opening full Flows data', () => {
  const edge = read('supabase/functions/applications/index.ts');
  const handlerStart = edge.indexOf('if (body.action === "listApplicantFlowLabels")');
  const handlerEnd = edge.indexOf('if (body.action === "deleteFlow")', handlerStart);
  const handler = edge.slice(handlerStart, handlerEnd);
  const backend = read('backend.js');
  const builder = read('builder.js');
  assert.ok(handlerStart >= 0 && handlerEnd > handlerStart);
  assert.match(handler, /admin\.auth\.getUser\(bearer\)/);
  assert.match(handler, /resolveApplicantsWorkspace\(req, auth\.user\.id, body\.workspaceId/);
  const resolver = edge.slice(edge.indexOf('async function resolveApplicantsWorkspace'), edge.indexOf('async function deleteFlowForOwner'));
  assert.match(resolver, /membership\?\.can_applicants/);
  assert.match(resolver, /workspace_subscriptions/);
  assert.match(handler, /select\("id,job_title,company_name"\)/);
  assert.doesNotMatch(handler, /flow_data|snapshot|responses|resume_path/);
  assert.match(backend, /listApplicantFlowLabels/);
  assert.match(builder, /applicantFlowLabels = await window\.PathwayBackend\.listApplicantFlowLabels\(\)/);
  assert.match(builder, /applicantFlowLabels\.find\(item => item\.cloudId === applicant\.flow_id\)/);
});

test('live published form submits while builder preview remains non-persistent', () => {
  const candidate = read('candidate.js');
  assert.match(candidate, /const live = Boolean\(!options\.preview && options\.publishedFlowId/);
  assert.match(candidate, /if \(!live\) \{ renderComplete\(\); return; \}/);
  assert.match(candidate, /window\.PathwayBackend\.submitApplication/);
  const notice = 'By submitting, you allow the company to use your information and answers to review your application';
  assert.ok(candidate.indexOf('Apply for this role') >= 0 && candidate.indexOf(notice) > candidate.indexOf('Apply for this role'));
  assert.doesNotMatch(candidate, /candidate-privacy-copy|privacy-consent|How your information is used|I have read and agree|name="privacyAcknowledged"/);
  assert.match(candidate, /if \(live\) state\.info\.privacyAcknowledged = true/);
  assert.match(candidate, /Preview mode · Your details are not uploaded or stored/);
  assert.match(read('apply.html'), /pathway\.js\?v=mw3-20261208b/);
  assert.match(read('index.html'), /pathway\.js\?v=mw3-20261208b/);
  assert.match(read('apply.html'), /candidate\.js\?v=mw3-20261208b/);
  assert.match(read('index.html'), /candidate\.js\?v=mw3-20261208b/);
  assert.match(read('apply.html'), /styles\.css\?v=mw3-20261208b/);
  assert.match(read('index.html'), /styles\.css\?v=mw3-20261208b/);
  assert.match(read('apply.html'), /backend\.js\?v=mw3-20261208b/);
  assert.match(read('apply.html'), /mountCandidate\(root, flow, \{ publishedFlowId \}\)/);
});

test('Nellio brand in candidate details and questions returns to app home', () => {
  const candidate = read('candidate.js');
  const auth = read('auth.js');
  const builder = read('builder.js');
  // since 2026-12-03 the header of both screens comes from company-brand.js (company logo + Powered by Nellio); the Nellio logo that links home is its fallback for a job with no company
  assert.equal((candidate.match(/brandModule\.headerHtml\(hasCompany \? brandView : null, t\('Nellio home'\)/g) || []).length, 1);
  assert.equal((candidate.match(/\$\{headerHtml\(\)\}/g) || []).length, 2, 'details and questions share the header');
  assert.match(read('company-brand.js'), /<a class="brand" href="\.\/" aria-label="\$\{esc\(nellioLabel\)\}">/);
  assert.doesNotMatch(candidate, /<a class="brand" href="#" aria-label="Nellio">/);
  assert.match(auth, /if \(context\.session\)[\s\S]*?onAuthenticated\(context\); return;[\s\S]*?renderAuth\(\);/);
  assert.match(builder, /else renderDashboard\(\);/);
});

test('numeric-only short answers render as digits-only text fields and are enforced by the public endpoint', () => {
  const candidate = read('candidate.js');
  const edge = read('supabase/functions/applications/index.ts');
  assert.match(candidate, /node\.numericOnly === true[\s\S]*?type="text" inputmode="numeric" pattern="\[0-9\]\*" data-numeric-only="true"/);
  assert.match(candidate, /addEventListener\('beforeinput'/);
  assert.match(candidate, /value\.replace\(\/\[\^0-9\]\/g, ''\)/);
  assert.match(candidate, /C\.isDigitsOnlyAnswer\(answer\)/);
  assert.match(edge, /function isDigitsOnlyAnswer\(value: unknown\)/);
  assert.match(edge, /return \/\^\[0-9\]\+\$\/\.test\(value\)/);
  assert.match(edge, /current\.numericOnly === true && !isDigitsOnlyAnswer\(answer\)/);
  assert.match(edge, /Use digits only \(0-9\)\./);
});

test('all live outcomes share a neutral submission screen with a working job-details return and clipboard share', () => {
  const candidate = read('candidate.js');
  const start = candidate.indexOf('function renderComplete()');
  const end = candidate.indexOf('\n    function complete(', start);
  const completion = candidate.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(completion, /const title = isPreview \? t\('Preview complete'\) : t\('Application submitted\.'\)/);
  assert.doesNotMatch(completion, /disqualif|accepted|subtype/i);
  assert.match(completion, /Your application has been received by/);
  assert.match(completion, /const vacancyUrl = window\.location\.href/);
  assert.match(completion, /<button class="btn btn-primary" id="finish-link" type="button">\$\{t\('Done'\)\}<\/button>/);
  assert.doesNotMatch(completion, /href="\$\{C\.esc\(vacancyUrl\)\}"/);
  assert.match(completion, /else returnToStart\(\)/);
  const resetStart = candidate.slice(candidate.indexOf('function returnToStart()'), candidate.indexOf('\n    async function copyJobLink'));
  assert.match(resetStart, /state\.screen = 'landing'/);
  assert.match(resetStart, /state\.current = start/);
  assert.match(resetStart, /state\.answers = \{\}/);
  assert.match(resetStart, /state\.submissionKey = crypto\.randomUUID\(\)/);
  assert.match(resetStart, /render\(\)/);
  assert.match(completion, /id="share-job"[\s\S]*?Share this job/);
  assert.doesNotMatch(completion, /Your application and resume are stored in this job/);
  assert.match(candidate, /navigator\.clipboard[\s\S]*?writeText\(url\)/);
  assert.match(candidate, /document\.execCommand\('copy'\)/);
  assert.match(completion, /Preview only · Your details and answers were not stored or sent to the company/);
});

test('Edge Function preflight uses a bodyless 204 response and allowlists the published Pages origin', () => {
  const edge = read('supabase/functions/applications/index.ts');
  assert.match(edge, /status === 204\s*\? new Response\(null, \{ status, headers \}\)/);
  assert.match(edge, /if \(req\.method === "OPTIONS"\) return response\(req, 204, \{\}\)/);
  assert.match(edge, /"https:\/\/soyfelps\.github\.io"/);
});

test('resume download reserves a browser tab during the click gesture and falls back to a short-lived secure link', () => {
  const builder = read('builder.js');
  const handlerStart = builder.indexOf("modalRoot.querySelectorAll('.js-download-resume').forEach(downloadButton => downloadButton.addEventListener('click'");
  const handler = builder.slice(handlerStart, handlerStart + 1200);
  assert.ok(handler.indexOf("window.open('about:blank'") < handler.indexOf('await window.PathwayBackend.getApplicantResumeUrl'));
  assert.match(handler, /tab\.location\.replace\(url\)/);
  assert.match(handler, /navigator\.clipboard\.writeText\(url\)/);
});

test('PDF preview uses an inline signed URL while download remains a separate forced-download link', () => {
  const backend = read('backend.js');
  const helperStart = backend.indexOf('async function getApplicantResumeUrl');
  const helper = backend.slice(helperStart, helperStart + 700);
  assert.match(helper, /download\s*\?\s*await bucket\.createSignedUrl\(path, 120, \{ download: filename \|\| true \}\)/);
  assert.match(helper, /:\s*await bucket\.createSignedUrl\(path, 120\)/);
  const builder = read('builder.js');
  assert.match(builder, /const isPdf = applicant\.resume_content_type === 'application\/pdf'/);
  assert.match(builder, /previewFrame\.src = url/);
  assert.match(builder, /previewFrame\.removeAttribute\('src'\)/);
  assert.match(builder, /getApplicantResumeUrl\(applicant\.resume_path, true, filename\)/);
  assert.match(builder, /Preview resume/);
  assert.match(builder, /if \(previewButton && !phoneLayout\) void loadPreview\(previewButton\)/);
  assert.doesNotMatch(builder, /Hide preview/, 'there is no hide/show toggle any more: the button only exists while the preview is closed');
  assert.match(read('styles.css'), /\.applicant-review-layout\{display:grid;grid-template-columns:minmax\(390px/);
  assert.match(read('styles.css'), /\.applicant-review-right \.applicant-resume-preview iframe\{flex:1/);
  assert.match(read('styles.css'), /@media\(max-width:760px\)\{\s*\.applicant-review-layout\{grid-template-columns:minmax\(0,1fr\)/);
});

test('resume Storage policies qualify the object-path column to avoid workspace.name shadowing', () => {
  const migration = read('supabase/migrations/20260926191710_fix_applicant_resume_storage_policy_path.sql');
  assert.equal((migration.match(/storage\.foldername\(storage\.objects\.name\)/g) || []).length, 2);
  assert.doesNotMatch(migration, /storage\.foldername\(name\)/);
});

test('dashboard shows new applicant and published-flow counts without loading applicant details', () => {
  const backend = read('backend.js');
  const builder = read('builder.js');
  const css = read('styles.css');
  assert.match(backend, /async function countNewApplicants\(workspaceId\)[\s\S]*select\('flow_id,candidate_email'\)[\s\S]*eq\('workspace_id', workspaceId\)[\s\S]*eq\('status', 'new'\)[\s\S]*new Set\(/);
  assert.match(backend, /countNewApplicants,/);
  const dashboardStart = builder.indexOf('function renderDashboard()');
  const dashboardEnd = builder.indexOf('async function renderApplicants()', dashboardStart);
  const dashboard = builder.slice(dashboardStart, dashboardEnd);
  assert.ok(dashboardStart >= 0 && dashboardEnd > dashboardStart);
  assert.match(dashboard, /id="dashboard-new-applicant-count"/);
  assert.ok(dashboard.includes("<span>${t('New applicants')}</span>"));
  assert.ok(dashboard.includes("<span>${t('Published flows')}</span>"));
  assert.match(dashboard, /if \(hasPermission\('applicants'\)\) void loadDashboardNewApplicantCount/);
  assert.doesNotMatch(dashboard, /Steps in your journeys|Saved to Supabase/);
  assert.ok(css.includes('.draft-tag{color:var(--slate-text)}.draft-tag .status-dot{background:var(--slate)'));
  assert.ok(css.includes('.published-tag .status-dot{background:var(--published-dot)'));
});

test('the column title stays at the top of the kanban board, alone once its cards have ended, and the box is unchanged before scrolling', () => {
  const styles = read('styles.css');
  const builder = read('builder.js');
  // the column is a transparent, full-height holder: its sticky title can stay after the box of its cards has ended
  assert.match(styles, /\.kanban-column\{min-width:0\}/);
  assert.match(styles, /\.kanban-board\{display:grid;[^}]*align-items:stretch;grid-auto-rows:max-content;align-content:start;/, 'every column is as tall as the tallest, the row following its content and not the board');
  const head = styles.match(/\.kanban-column-head\{position:sticky;[^}]*\}/);
  assert.ok(head, 'the column head is sticky');
  assert.match(head[0], /top:0/);
  assert.match(head[0], /z-index:3/, 'above the cards');
  assert.match(head[0], /padding:14px 14px 12px/);
  assert.match(head[0], /background:var\(--surface\)/, 'the cards scrolling under it are hidden');
  assert.match(head[0], /border:1px solid var\(--border-subtle\);border-bottom-width:0;border-radius:11px 11px 0 0/, 'the top of the old column box');
  assert.match(styles, /\.kanban-column-body\{min-height:322px;padding:0 12px 12px;background:var\(--surface\);border:1px solid var\(--border-subtle\);border-top-width:0;border-radius:0 0 11px 11px\}/, 'the rest of the old column box, ending with the last card');
  assert.match(styles, /\.kanban-column\.is-title-only \.kanban-column-head\{border-bottom-width:1px;border-radius:11px\}/, 'a title left alone is a whole rounded box');
  assert.match(styles, /\.kanban-column\.drag-over \.kanban-column-head,\.kanban-column\.drag-over \.kanban-column-body\{background:var\(--tint\);border-color:var\(--green-hover\)\}/, 'the drop highlight follows the visible box');
  assert.equal((builder.match(/class="kanban-column-body"/g) || []).length, 3, 'every kind of column has its body (collapsed Failed, open Failed, normal)');
  assert.match(builder, /column\.classList\.toggle\('is-title-only', body\.getBoundingClientRect\(\)\.bottom <= head\.getBoundingClientRect\(\)\.bottom\)/);
  assert.match(builder, /kanbanBoard\.addEventListener\('scroll', [\s\S]*\{ passive: true \}\)/, 'the scroll handler is passive and throttled by the browser frame');});

test('redrawing the board (moving a card, opening Failed, background updates) keeps the scroll where it was; only a new search starts from the top', () => {
  const builder = read('builder.js');
  assert.match(builder, /function renderApplicantBoard\(\{ resetScroll = false \} = \{\}\)/);
  assert.match(builder, /const saved = resetScroll \? null : \{ top: oldBoard \? oldBoard\.scrollTop : 0, left: oldBoard \? oldBoard\.scrollLeft : 0, pageTop: oldPage \? oldPage\.scrollTop : 0, windowTop: window\.scrollY \};/);
  assert.match(builder, /board\.scrollTop = saved\.top; board\.scrollLeft = saved\.left;/);
  // the scroll is put back before the title-only state is measured
  assert.ok(builder.indexOf('board.scrollTop = saved.top') < builder.indexOf('const markTitleOnly'), 'scroll restored before the titles are measured');
  assert.match(builder, /applicantSearch = event\.target\.value;\s*renderApplicantBoard\(\{ resetScroll: true \}\);/, 'a new search starts from the top');
});

test('the Applicants toolbar keeps job filter, search, Refresh and Customize in one row, and the job filter can be searched', () => {
  const builder = read('builder.js');
  const styles = read('styles.css');
  const start = builder.indexOf('<div class="applicants-tools">');
  const tools = builder.slice(start, builder.indexOf('<div id="applicants-content">', start));
  for (const id of ['applicant-flow-filter', 'applicant-search', 'refresh-applicants', 'customize-stages']) assert.ok(tools.includes(`id="${id}"`), `${id} is inside the toolbar`);
  assert.match(tools, /<input id="applicant-flow-filter"[^>]*role="combobox"/, 'a text field with a list, not a plain select');
  assert.equal(builder.includes('applicant-stage-toggle-wrap'), false);
  assert.match(builder, /function mountApplicantJobCombobox\(scope, onPick\)/);
  assert.match(builder, /option\.label\.toLowerCase\(\)\.includes\(needle\)/, 'the list narrows as you type');
  assert.match(builder, /'ArrowDown'[\s\S]*'ArrowUp'[\s\S]*'Enter'[\s\S]*'Escape'/, 'keyboard support');
  assert.match(styles, /\.applicants-tools \.btn\{height:39px;/, 'buttons are as tall as the fields (39px)');
  assert.match(styles, /\.applicants-filter,\.applicants-search\{height:39px;/);
});

test('the job filter shows a drawn chevron that flips while the list is open', () => {
  const builder = read('builder.js');
  const styles = read('styles.css');
  assert.match(builder, /<span class="job-combobox-chevron" aria-hidden="true"><svg viewBox="0 0 20 20"/);
  assert.match(styles, /\.job-combobox \.applicants-filter\[aria-expanded="true"\] ~ \.job-combobox-chevron\{transform:translateY\(-50%\) rotate\(180deg\)\}/);
});

test('the applicants board keeps its horizontal scroll bar in view: every rule that makes it as tall as the window has a valid selector', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'styles.css'), 'utf8');
  assert.ok(css.includes('.workspace-body.is-board #applicants-content{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}'), 'the content area of the board fills what is left of the window');
  assert.ok(!/\.workspace-body\.is-board\s+\.workspace-body\.is-board/.test(css), 'no selector repeats itself (it would match nothing)');
  assert.ok(css.includes('.workspace-body.is-board .kanban-board{flex:1 1 auto;min-height:300px;overflow:auto;'), 'the board scrolls inside itself');
});
