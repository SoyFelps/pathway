/* Company career page (2026-12-18, plano-pagina-carreira.md): nellio.app/careers?c=<slug> lists the open jobs a company chose to list there.
   Owner decisions: the page speaks the visitor's browser language (each job page then speaks the job's language); filters appear only
   above 6 open jobs; anything unavailable (unknown link, page off, no paid plan, workspace scheduled for deletion) shows one neutral
   message; an old link of a renamed company moves to the current one. A job opens in a new tab (the career page stays open). The server (get_career_page) sends only public data. */
(function () {
  const I = window.PathwayI18n;
  const tr = I.forLanguage(I.browserLanguage());
  const { t, tn } = tr;
  const esc = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const FILTER_FROM = 7; // filters only above 6 open jobs
  const MODES = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' };

  function slugFromAddress() {
    const match = window.location.search.match(/(?:^|[?&])c=([^&]+)/);
    if (!match) return '';
    try { return decodeURIComponent(match[1]).trim().toLowerCase(); } catch (_) { return ''; }
  }

  function placeOf(job) {
    if (job.workMode === 'remote') {
      const countries = window.PathwayCore ? window.PathwayCore.remoteCountriesOf(job.remoteCountries) : [];
      if (countries[0] === 'GLOBAL') return t('Any country');
      const geo = window.PathwayGeo;
      return countries.map(code => (geo ? geo.countryDisplayName(code, tr.language) : code)).join(', ');
    }
    return typeof job.workLocation === 'string' ? job.workLocation.trim() : '';
  }

  function renderUnavailable(root) {
    document.title = t('Page not available') + ' · Nellio';
    root.innerHTML = `<main class="invalid-screen"><section class="invalid-content"><div class="invalid-mark" aria-hidden="true">!</div><h1>${esc(t('This page is not available.'))}</h1><p>${esc(t('The link may be wrong, or the company no longer shows this page.'))}</p><a class="btn btn-primary" href="./">${esc(t('Go to Nellio'))}</a></section></main>`;
  }

  function render(root, page) {
    const jobs = Array.isArray(page.jobs) ? page.jobs : [];
    const logoUrl = window.PathwayCandidate ? window.PathwayCandidate.companyLogoUrl({ logoPath: page.logoPath }) : '';
    const view = { companyName: page.name || '', brandLogoUrl: logoUrl, brandColor: page.primaryColor || '' };
    const brand = window.NellioBrand;
    document.title = t('Jobs at {company}', { company: page.name || '' }) + ' · Nellio';
    document.documentElement.lang = tr.language;
    root.classList.add('candidate-root');
    root.style.cssText = brand ? brand.style(view, { accents: true }) : '';
    const state = { search: '', mode: '', place: '' };
    const places = [...new Set(jobs.map(placeOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, tr.language));
    const modes = [...new Set(jobs.map(job => job.workMode).filter(mode => MODES[mode]))];
    const showFilters = jobs.length >= FILTER_FROM;

    const jobHtml = job => {
      const mode = MODES[job.workMode] ? t(MODES[job.workMode]) : '';
      const place = placeOf(job);
      const chips = [mode, place].filter(Boolean).map(text => `<span class="meta-chip">${esc(text)}</span>`).join('');
      return `<li><a class="career-job" href="apply.html?id=${encodeURIComponent(job.id)}" target="_blank" rel="noopener"><span class="career-job-title">${esc(job.title || t('Open position'))}</span>${chips ? `<span class="job-meta career-job-meta">${chips}</span>` : ''}<span class="career-job-go" aria-hidden="true">→</span></a></li>`;
    };
    const visible = () => jobs.filter(job => {
      if (state.mode && job.workMode !== state.mode) return false;
      if (state.place && placeOf(job) !== state.place) return false;
      if (state.search && !String(job.title || '').toLocaleLowerCase(tr.language).includes(state.search.toLocaleLowerCase(tr.language))) return false;
      return true;
    });
    const listHtml = () => {
      const shown = visible();
      if (!jobs.length) return `<p class="career-empty">${esc(t('There are no open jobs right now. Come back soon.'))}</p>`;
      if (!shown.length) return `<p class="career-empty">${esc(t('No jobs match these filters.'))}</p>`;
      return `<ul class="career-job-list">${shown.map(jobHtml).join('')}</ul>`;
    };
    const filtersHtml = () => !showFilters ? '' : `<div class="career-filters" role="search">`
      + `<input class="text-input" type="search" id="career-search" placeholder="${esc(t('Search jobs'))}" aria-label="${esc(t('Search jobs'))}">`
      + (modes.length > 1 ? `<select class="text-input" id="career-mode" aria-label="${esc(t('Work model'))}"><option value="">${esc(t('All work models'))}</option>${modes.map(mode => `<option value="${esc(mode)}">${esc(t(MODES[mode]))}</option>`).join('')}</select>` : '')
      + (places.length > 1 ? `<select class="text-input" id="career-place" aria-label="${esc(t('Location'))}"><option value="">${esc(t('All locations'))}</option>${places.map(place => `<option value="${esc(place)}">${esc(place)}</option>`).join('')}</select>` : '')
      + `</div>`;

    const header = brand ? brand.headerHtml(view, t('Nellio home'), '') : '';
    const footer = brand ? brand.footerHtml('') : '';
    root.innerHTML = `<div class="candidate-app career-app">${header}<main class="career-page"><section class="career-hero"><div class="job-kicker">${esc(t('Careers'))}</div><h1 class="job-title">${esc(t('Jobs at {company}', { company: page.name || '' }))}</h1></section><div class="career-layout${page.description ? '' : ' no-about'}">${page.description ? `<aside class="career-aside" aria-label="${esc(t('About the company'))}"><p class="career-about">${esc(page.description)}</p></aside>` : ''}`
      + `<section class="career-jobs" aria-labelledby="career-jobs-title"><h2 id="career-jobs-title">${esc(tn('{count} open job', '{count} open jobs', jobs.length))}</h2>${filtersHtml()}<div id="career-list">${listHtml()}</div></section></div></main><footer class="candidate-footer">${footer}</footer></div>`;
    const repaint = () => { root.querySelector('#career-list').innerHTML = listHtml(); };
    root.querySelector('#career-search')?.addEventListener('input', event => { state.search = event.target.value.trim(); repaint(); });
    root.querySelector('#career-mode')?.addEventListener('change', event => { state.mode = event.target.value; repaint(); });
    root.querySelector('#career-place')?.addEventListener('change', event => { state.place = event.target.value; repaint(); });
  }

  async function start() {
    const root = document.getElementById('career-app');
    const slug = slugFromAddress();
    if (!slug || !/^[a-z0-9-]{1,80}$/.test(slug) || !window.PathwayBackend) return renderUnavailable(root);
    let page = null;
    try { page = await window.PathwayBackend.getCareerPage(slug); } catch (_) { page = null; }
    // An old link of a renamed company: move to the current one (replace, so Back does not loop).
    if (page && typeof page.redirect === 'string' && /^[a-z0-9-]{1,80}$/.test(page.redirect)) {
      window.location.replace('careers?c=' + encodeURIComponent(page.redirect));
      return;
    }
    if (!page || !page.slug) return renderUnavailable(root);
    render(root, page);
  }

  window.PathwayCareers = { start, placeOf, FILTER_FROM };
  start();
})();
