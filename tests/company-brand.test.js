const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const brand = () => {
  const window = { PATHWAY_SUPABASE_CONFIG: { url: 'https://abc.supabase.co' } };
  vm.runInNewContext(read('company-brand.js'), { window, URL });
  return window.NellioBrand;
};

test('the interview and room pages show the company logo or name, "Powered by Nellio", and the company colour on the primary buttons', () => {
  const b = brand();
  const logo = 'https://abc.supabase.co/storage/v1/object/public/company-logos/a/b/logo.png';
  const withLogo = b.headerHtml({ companyName: 'Acme', brandLogoUrl: logo }, 'Nellio home');
  assert.ok(withLogo.includes(`<img class="candidate-header-logo" src="${logo}" alt="Acme">`));
  assert.ok(withLogo.includes('Powered by Nellio'));
  assert.ok(!withLogo.includes('nellio-logo.svg'), 'the Nellio logo is replaced by the company');
  const noLogo = b.headerHtml({ companyName: 'Acme <b>', brandLogoUrl: '' }, 'x');
  assert.ok(noLogo.includes('<span class="candidate-header-company">Acme &lt;b&gt;</span>'));
  assert.ok(!b.headerHtml({ companyName: 'Acme', brandLogoUrl: 'https://evil.test/x.png' }, 'x').includes('evil.test'), 'only logos of this project');
  assert.ok(b.headerHtml(null, 'Nellio home').includes('nellio-logo.svg'), 'before loading: the Nellio logo');
  assert.equal(b.style({}), '', 'no colour: the Nellio green stays');
  assert.equal(b.style({ brandColor: 'red' }), '');
  assert.match(b.style({ brandColor: '#3556c8' }), /^--fill:#3556c8;--fill-deep:#[0-9a-f]{6};--brand-on:#ffffff$/);
  assert.match(b.style({ brandColor: '#f5e663' }), /--brand-on:#17251e/, 'a pale colour gets dark text');
});

test('the functions send the company logo and colour, and the pages load the brand script', () => {
  for (const fn of ['interviews', 'meetings', 'culture-test', 'behavior-test', 'rejection-email']) assert.equal(read(`supabase/functions/${fn}/brand-mail.ts`), read('supabase/functions/applications/brand-mail.ts'), `${fn}: identical copy`);
  assert.ok(read('supabase/functions/meetings/index.ts').includes('brandLogoUrl: ctx.brandLogoUrl, brandColor: ctx.brandColor'));
  assert.ok(read('supabase/functions/interviews/index.ts').includes('brandLogoUrl: ctx.brandLogoUrl, brandColor: ctx.brandColor,\n    kind: iv.kind'));
  for (const page of ['interview.html', 'meeting.html', 'lab/room.html']) {
    const html = read(page);
    assert.ok(html.includes('company-brand.js?v='), page);
    assert.ok(html.indexOf('company-brand.js') < html.search(/(interview|meeting)\.js/), `${page}: brand before the page code`);
  }
  assert.ok(read('styles.css').includes('.candidate-app .btn-primary,.candidate-root .btn-primary{color:var(--brand-on)}'));
});

test('the public job page is white label (2026-12-03): company header on every step, company colour for buttons and highlights, colour read live from the company', () => {
  const candidate = read('candidate.js');
  assert.match(candidate, /root\.style\.cssText = brandModule \? brandModule\.style\(brandView, \{ accents: true \}\)/);
  assert.match(candidate, /brandColor: options\.brandColor \|\| sourceFlow\.brandColor/);
  assert.ok(read('builder.js').includes("brandColor: companies.find(item => item.id === flow.companyId)?.primaryColor || ''"), 'the editor preview uses the company colour too');
  const sql = read('supabase/migrations/20261204140000_published_flow_brand_color.sql');
  assert.match(sql, /jsonb_build_object\('jobLanguage', f\.interview_language, 'brandColor', c\.primary_color\)/);
  assert.match(sql, /left join public\.workspace_companies c/);
  assert.match(sql, /\(n\.node - 'autoFailOptions'\) - 'autoFailBelow'\) - 'autoFailAbove'/, 'auto-fail rules stay hidden from candidates');
  for (const page of ['apply.html', 'index.html']) {
    const html = read(page);
    assert.ok(html.indexOf('company-brand.js') > 0 && html.indexOf('company-brand.js') < html.indexOf('candidate.js'), `${page}: brand script before candidate.js`);
  }
});

test('a pale company colour keeps dark text on buttons and gets a darker accent for thin lines; no colour = no override', () => {
  global.window = { PATHWAY_SUPABASE_CONFIG: { url: 'https://x.supabase.co' } };
  delete require.cache[require.resolve('../company-brand.js')];
  require('../company-brand.js');
  const { style } = global.window.NellioBrand;
  assert.equal(style({ brandColor: '' }, { accents: true }), '');
  assert.equal(style({ brandColor: 'red' }, { accents: true }), '');
  const pale = style({ brandColor: '#ffe14d' }, { accents: true });
  assert.match(pale, /--fill:#ffe14d/);
  assert.match(pale, /--brand-on:#17251e/);
  assert.doesNotMatch(pale, /--green-mid:#ffe14d/, 'the progress bar is darker than a pale colour');
  const dark = style({ brandColor: '#1a3a8f' }, { accents: true });
  assert.match(dark, /--brand-on:#ffffff/);
  assert.match(dark, /--green-mid:#1a3a8f/);
  assert.doesNotMatch(style({ brandColor: '#1a3a8f' }), /--green/, 'accents only where asked (interview page and room keep their look)');
  delete global.window;
});
