// Publication settings (closing date, career page) and the company career page (2026-12-18, plano-pagina-carreira.md).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('the two migrations: columns, guard trigger, slug rules and the public functions', () => {
  const pub = read('supabase/migrations/20261218100000_job_publication.sql');
  assert.match(pub, /add column if not exists closes_at timestamptz/);
  assert.match(pub, /add column if not exists career_page boolean not null default false/);
  assert.ok(pub.includes("- 'closes_at' - 'career_page' - 'updated_at' - 'flow_data') = (to_jsonb(old)"), 'publication settings never count as unpublished changes');
  assert.match(pub, /new\.closes_at <= now\(\)/);
  assert.match(pub, /workspace_has_active_subscription\(new\.workspace_id\)/);
  assert.match(pub, /'closed', \(f\.closes_at is not null and f\.closes_at <= now\(\)\)/);

  const career = read('supabase/migrations/20261218110000_career_page.sql');
  assert.match(career, /create table if not exists public\.company_career_slug_history/);
  assert.match(career, /alter table public\.company_career_slug_history enable row level security;/);
  assert.match(career, /revoke all on public\.company_career_slug_history from public, anon, authenticated;/);
  assert.match(career, /grant all on public\.company_career_slug_history to service_role;/);
  for (const word of ['admin', 'nellio', 'pathway', 'api', 'www', 'careers', 'jobs', 'vagas', 'support', 'help']) assert.ok(career.includes(`'${word}'`), word + ' is reserved');
  assert.match(career, /order by created_at, id/, 'backfill: the oldest company keeps the plain name');
  assert.match(career, /create unique index if not exists workspace_companies_career_slug_key/);
  assert.match(career, /new\.career_enabled := false;/, 'a new company starts with the page off');
  assert.match(career, /current_setting\('pathway\.career_page_change', true\)/, 'only set_company_career_page turns the page on or off');
  assert.match(career, /grant execute on function public\.get_career_page\(text\) to anon, authenticated, service_role;/);
  assert.match(career, /and f\.career_page\s+and \(f\.closes_at is null or f\.closes_at > now\(\)\)/, 'the page lists only open jobs chosen for it');
  assert.match(career, /'careerSlug', case when f\.career_page and c\.career_enabled then c\.career_slug end/);
});

test('the applications function refuses after the closing date', () => {
  const index = read('supabase/functions/applications/index.ts');
  assert.ok(index.includes('active_published_flow_id,interview_language,closes_at")'));
  assert.ok(index.includes('if (flow.closes_at && Date.parse(flow.closes_at) <= Date.now()) throw new Error("Applications for this job are closed.");'));
});

test('backend: the publication settings stay out of flow_data and are written only when they change', () => {
  const backend = read('backend.js');
  assert.ok(backend.includes('closesAt: row.closes_at || null, careerPage: row.career_page === true'));
  assert.ok(backend.includes("if ('closesAt' in options && (options.closesAt || null) !== (flow.closesAt || null)) columns.closes_at = options.closesAt || null;"));
  assert.ok(backend.includes('async function setFlowPublication(flow, workspace, options = {})'));
  assert.ok(backend.includes("client.rpc('set_company_career_page'"));
  assert.ok(backend.includes("client.rpc('get_career_page'"));
  assert.ok(backend.includes("new URL('careers', window.location.href)"));
});

test('editor: Where to publish before publishing, Publication button, card tags, Companies switch', () => {
  const builder = read('builder.js');
  assert.ok(builder.includes("showPublicationWindow(flow, 'publish', options => publishWithOptions(flow, options));"));
  assert.ok(builder.includes('id="publication-btn"') && builder.includes('id="flow-publication"'));
  assert.ok(!builder.includes('<button class="btn" id="copy-job-url">${t(\'Copy job link\')}</button>'), 'the editor shows Publication instead of Copy job link');
  assert.ok(builder.includes('${publicationTagsHtml(flow)}'));
  assert.ok(builder.includes("23, 59, 59, 999).toISOString()"), 'the date closes at the end of the day in the person\'s time zone');
  assert.ok(builder.includes('data-career-company=') && builder.includes('function showCompanyCareer(company)'));
  assert.ok(builder.includes('company-career-rename'), 'renaming warns that the link changes');
});

test('job page: closed notice and the link to the career page', () => {
  const candidate = read('candidate.js');
  assert.ok(candidate.includes('const closed = live && sourceFlow.closed === true;'));
  assert.ok(candidate.includes('${closed ? closedCardHtml() : state.screen'));
  assert.ok(candidate.includes("/^[a-z0-9-]{1,80}$/.test(String(sourceFlow.careerSlug || ''))"));
  assert.ok(candidate.includes("t('Hiring team'))}</span></div>${careerLinkHtml(brandName)}"), 'the link sits below the job tags');
});

test('careers.html loads its files with the current version and careers.js follows the owner rules', () => {
  const html = read('careers.html');
  const index = read('index.html');
  const version = (index.match(/styles\.css\?v=([\w-]+)/) || [])[1];
  assert.ok(version);
  for (const file of ['styles.css', 'i18n.js', 'pathway.js', 'geo.js', 'company-brand.js', 'candidate.js', 'backend.js', 'careers.js']) assert.ok(html.includes(`${file}?v=${version}`), file);
  assert.ok(!html.includes('turnstile-config.js') && !html.includes('stripe-config.js'));
  const careers = read('careers.js');
  assert.match(careers, /const FILTER_FROM = 7;/, 'filters only above 6 jobs');
  assert.match(careers, /I\.forLanguage\(I\.browserLanguage\(\)\)/, 'visitor browser language');
  assert.match(careers, /window\.location\.replace\('careers\?c=' \+ encodeURIComponent\(page\.redirect\)\)/);
  assert.ok(careers.includes("t('This page is not available.')"));
  assert.ok(careers.includes('href="apply.html?id=${encodeURIComponent(job.id)}" target="_blank" rel="noopener"'), 'a job opens in a new tab');
});
