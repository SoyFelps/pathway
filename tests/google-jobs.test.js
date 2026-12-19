const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const migration = read('supabase/migrations/20261218140000_google_jobs.sql');

// job-seo.js runs with the real pathway.js and geo.js (country names in three languages).
function seo() {
  const ctx = { console, Intl, navigator: { language: 'en' }, document: { documentElement: { lang: 'en' } }, localStorage: { getItem() { return null; }, setItem() {} } };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const file of ['locales/pt-BR.js', 'locales/es.js', 'i18n.js', 'pathway.js', 'geo.js', 'job-seo.js']) vm.runInContext(read(file), ctx, { filename: file });
  return ctx.PathwayJobSeo;
}
const baseJob = { jobTitle: 'Backend Engineer', jobDescription: 'Build APIs.\nShip often.', companyName: 'Acme', companyProfile: { name: 'Acme', logoUrl: 'https://cdn.example/logo.png' }, publishedAt: '2026-12-18T10:00:00Z' };

test('a new publication setting: existing jobs stay off, it never counts as an unpublished change and needs a paid plan to turn on', () => {
  assert.match(migration, /add column if not exists google_jobs boolean not null default false;/);
  assert.equal(/update public\.application_flows set google_jobs/i.test(migration), false, 'nothing turns Google on for the jobs published before');
  assert.match(migration, /- 'career_page' - 'google_jobs' - 'updated_at' - 'flow_data'\) = \(to_jsonb\(old\)/);
  assert.match(migration, /if new\.google_jobs and \(tg_op = 'INSERT' or not old\.google_jobs\)\s+and not public\.workspace_has_active_subscription\(new\.workspace_id\)/);
  assert.match(migration, /before insert or update of closes_at, career_page, google_jobs on public\.application_flows/);
});

test('the queue tables are closed to the browser and keep no foreign key (the "deleted" notice survives a deleted job)', () => {
  for (const table of ['google_job_index', 'google_job_notices']) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security;`));
    assert.match(migration, new RegExp(`revoke all on public\\.${table} from public, anon, authenticated;`));
    assert.match(migration, new RegExp(`grant all on public\\.${table} to service_role;`));
  }
  const index = migration.slice(migration.indexOf('create table public.google_job_index'), migration.indexOf('create index google_job_index_due_idx'));
  assert.equal(/references/.test(index), false);
  for (const fn of ['google_jobs_desired()', 'google_jobs_due(integer, integer)', 'google_jobs_record(uuid, text, text, text, text)', 'google_jobs_sitemap()', 'google_jobs_kick()']) {
    assert.ok(migration.includes(`revoke all on function public.${fn} from public, anon, authenticated;`), fn);
    assert.ok(migration.includes(`grant execute on function public.${fn} to service_role;`), fn);
  }
  assert.match(migration, /cron\.schedule\('google-jobs-tick', '\*\/5 \* \* \* \*'/);
});

test('the jobs that should be on Google follow the job page rules: published, Google on, not closed, paid plan, not frozen, valid', () => {
  const desired = migration.slice(migration.indexOf('create or replace function public.google_jobs_desired()'), migration.indexOf('create or replace function public.google_jobs_due'));
  for (const rule of ["f.publication_status = 'published'", 'and f.google_jobs', '(f.closes_at is null or f.closes_at > now())', 'public.flow_data_is_valid(f.flow_data)', 'public.workspace_has_active_subscription(f.workspace_id)', 'not public.workspace_is_frozen(f.workspace_id)']) assert.ok(desired.includes(rule), rule);
  assert.match(migration, /'googleJobs', \(f\.google_jobs and \(f\.closes_at is null or f\.closes_at > now\(\)\)\)/, 'the page drops the Google data of a closed job');
  assert.match(migration, /least\(greatest\(coalesce\(p_limit, 50\), 0\), v_left\)/, 'never more than the daily quota left');
  assert.match(migration, /for update of i skip locked/);
});

test('the function runs in dry-run mode without the Google key, and the sitemap is plain text with addresses only', () => {
  const index = read('supabase/functions/google-jobs/index.ts');
  const google = read('supabase/functions/google-jobs/google.ts');
  assert.match(index, /const LIVE = Boolean\(account\) && APP_URL\.startsWith\("https:\/\/"\) && !\/localhost\|127\\\.0\\\.0\\\.1\/\.test\(APP_URL\);/);
  assert.match(index, /if \(!LIVE\) \{ result = "dry_run";/);
  assert.match(index, /"https:\/\/indexing\.googleapis\.com\/v3\/urlNotifications:publish"/);
  assert.match(google, /scope: "https:\/\/www\.googleapis\.com\/auth\/indexing"/);
  assert.match(index, /"Content-Type": "text\/plain; charset=utf-8", "Cache-Control": "public, max-age=3600"/);
  assert.match(google, /return rows\.map\(\(row\) => jobUrl\(appUrl, row\.published_flow_id\)\)\.join\("\\n"\)/);
  assert.match(read('robots.txt'), /Sitemap: https:\/\/gftnghlkuiuhuwyaajdn\.supabase\.co\/functions\/v1\/google-jobs\?sitemap=1/);
  assert.match(read('robots.txt'), /Disallow: \/lab\//);
});

test('JobPosting: on-site job with city and country (any of the three languages), hybrid goes as on-site, dates and text escaped', () => {
  const S = seo();
  const onsite = S.jobPosting({ ...baseJob, workMode: 'hybrid', workLocation: 'São Paulo, São Paulo, Brasil', closesAt: '2027-01-30T23:59:59Z' }, 'pub-1');
  assert.equal(onsite['@type'], 'JobPosting');
  assert.deepEqual(JSON.parse(JSON.stringify(onsite.jobLocation)), { '@type': 'Place', address: { '@type': 'PostalAddress', addressCountry: 'BR', addressLocality: 'São Paulo', addressRegion: 'São Paulo' } });
  assert.equal(onsite.jobLocationType, undefined, 'a hybrid job is not marked remote');
  assert.equal(onsite.validThrough, '2027-01-30T23:59:59.000Z');
  assert.equal(onsite.datePosted, '2026-12-18T10:00:00.000Z');
  assert.equal(onsite.url, 'https://nellio.app/apply.html?id=pub-1');
  assert.equal(onsite.directApply, true);
  assert.equal(onsite.hiringOrganization.logo, 'https://cdn.example/logo.png');
  assert.equal(S.jobPosting({ ...baseJob, jobDescription: 'Use <b>Go</b>' , workMode: 'onsite', workLocation: 'Berlin, Alemanha' }, 'x').description, 'Use &lt;b&gt;Go&lt;/b&gt;');
  assert.equal(S.countryCode('Estados Unidos'), 'US');
  assert.equal(S.countryCode('United Kingdom'), 'GB');
});

test('JobPosting: remote jobs list their countries; Global lists every country where Google Jobs exists', () => {
  const S = seo();
  const remote = S.jobPosting({ ...baseJob, workMode: 'remote', remoteCountries: ['BR', 'PT'] }, 'pub-2');
  assert.equal(remote.jobLocationType, 'TELECOMMUTE');
  assert.deepEqual(JSON.parse(JSON.stringify(remote.applicantLocationRequirements)), [{ '@type': 'Country', name: 'Brazil' }, { '@type': 'Country', name: 'Portugal' }]);
  assert.equal(remote.jobLocation, undefined);
  const global = S.jobPosting({ ...baseJob, workMode: 'remote', remoteCountries: ['GLOBAL'] }, 'pub-3');
  assert.equal(global.applicantLocationRequirements.length, S.GOOGLE_JOBS_COUNTRIES.length);
  assert.ok(S.GOOGLE_JOBS_COUNTRIES.includes('US') && S.GOOGLE_JOBS_COUNTRIES.includes('BR') && S.GOOGLE_JOBS_COUNTRIES.includes('PT'));
  assert.equal(new Set(S.GOOGLE_JOBS_COUNTRIES).size, S.GOOGLE_JOBS_COUNTRIES.length, 'no country twice');
});

test('no JobPosting without what Google needs: description, work model, a readable country', () => {
  const S = seo();
  assert.equal(S.jobPosting({ ...baseJob, jobDescription: ' ', workMode: 'remote', remoteCountries: ['BR'] }, 'x'), null);
  assert.equal(S.jobPosting({ ...baseJob, workMode: '' }, 'x'), null);
  assert.equal(S.jobPosting({ ...baseJob, workMode: 'onsite', workLocation: 'Somewhere' }, 'x'), null);
  assert.equal(S.jobPosting({ ...baseJob, workMode: 'remote', remoteCountries: [] }, 'x'), null);
});

test('the job page: JobPosting + canonical only for a job on Google, "noindex" otherwise, and the data can never close its script tag', () => {
  const seoSource = read('job-seo.js');
  assert.ok(seoSource.includes("const posting = flow && flow.googleJobs === true && !flow.closed ? jobPosting(flow, publishedFlowId) : null;"));
  assert.ok(seoSource.includes("if (!posting) { setRobots(doc, 'noindex'); return null; }"));
  assert.ok(seoSource.includes("script.textContent = JSON.stringify(posting).replace(/</g, '\\\\u003c');"));
  const apply = read('apply.html');
  assert.equal(/<meta name="robots"/.test(apply), false, 'the fixed HTML never says noindex');
  assert.match(apply, /<script src="job-seo\.js\?v=mw3-[0-9a-z]+"><\/script>/);
  assert.ok(apply.includes("if (error && error.message === 'This application link is invalid or unavailable.') seo(null);"), 'a passing network error does not hide a real job');
  assert.ok(apply.includes('seo(flow, publishedFlowId);'));
});

test('the "Where to publish" window: Google on by default for new jobs only, locked on by the career page, and what it still needs', () => {
  const builder = read('builder.js');
  assert.ok(builder.includes("const googleOn = canGoogle && (careerOn || (editing || flow.publishedAt ? flow.googleJobs === true : true));"));
  assert.ok(builder.includes("if (canGoogle && careerBox.checked) { googleBox.checked = true; googleBox.disabled = true; }"));
  assert.ok(builder.includes("if (options.googleJobs && googleJobsProblem(flow)) { paintGoogle();"));
  assert.ok(builder.includes("if (flow.googleJobs) items.push(item(PUB_ICONS.google, t('Listed on Google Jobs'), ''));"));
  const backend = read('backend.js');
  assert.ok(backend.includes("if ('googleJobs' in options) columns.google_jobs = options.googleJobs === true;"));
  assert.ok(backend.includes('googleJobs: row.google_jobs === true'));
});

test('owner fixes of 2026-12-19: hidden field errors stay hidden, the big description window refreshes the requirements, quiet card icons', () => {
  const css = read('styles.css');
  assert.ok(css.includes('.field-error[hidden]{display:none}'), '.field-error{display:block} must not beat the hidden attribute');
  assert.ok(css.indexOf('.field-error[hidden]{display:none}') > css.indexOf('.field-error{display:block'));
  assert.ok(css.includes('.field-group .remote-global-switch{margin-top:12px}'));
  const builder = read('builder.js');
  assert.ok(builder.includes('if (small) small.value = value; refreshLanguage(); requirementsField?.refresh(); }));'));
  assert.ok(builder.includes("return items.length ? '<span class=\"flow-pub-info\">' + items.join('') + '</span>' : '';"));
  assert.equal(builder.includes('flow-pub-tag'), false, 'the old pills are gone');
  assert.ok(read('job-seo.js').includes("const title = clean(flow.jobTitle, 200).replace(/\\s+/g, ' ');"));
});
