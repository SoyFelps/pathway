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
  for (const fn of ['interviews', 'meetings']) assert.equal(read(`supabase/functions/${fn}/brand-mail.ts`), read('supabase/functions/applications/brand-mail.ts'), `${fn}: identical copy`);
  assert.ok(read('supabase/functions/meetings/index.ts').includes('brandLogoUrl: ctx.brandLogoUrl, brandColor: ctx.brandColor'));
  assert.ok(read('supabase/functions/interviews/index.ts').includes('brandLogoUrl: ctx.brandLogoUrl, brandColor: ctx.brandColor,\n    kind: iv.kind'));
  for (const page of ['interview.html', 'meeting.html', 'lab/room.html']) {
    const html = read(page);
    assert.ok(html.includes('company-brand.js?v='), page);
    assert.ok(html.indexOf('company-brand.js') < html.search(/(interview|meeting)\.js/), `${page}: brand before the page code`);
  }
  assert.ok(read('styles.css').includes('.candidate-app .btn-primary{color:var(--brand-on)}'));
});
