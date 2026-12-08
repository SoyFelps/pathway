/* The culture fit page (culture.html; plano-fit-cultural.md). Opened from an e-mail, no sign-in: the secret after the # is the key.
 * Two kinds of link: a CANDIDATE answers what matters to them at work; a person invited by a company DESCRIBES the company's culture.
 * Opening the page changes nothing; the answers are saved step by step and sent at the end. Every text follows the language the server
 * gives (the job's language for a candidate, the inviter's language for a company), like the interview page.
 * A candidate may tick, before sending, "keep my answers in Nellio for 6 months"; a later culture test then offers to use those answers
 * (compared with the new company's culture) or to answer again. The candidate never sees a result. */
(function () {
  const I18N = window.PathwayI18n;
  const config = window.PATHWAY_SUPABASE_CONFIG || {};
  const FUNCTION_URL = `${String(config.url || '').replace(/\/$/, '')}/functions/v1/culture-test`;
  const root = document.getElementById('culture-app');
  let tr = I18N ? I18N.forLanguage(I18N.language) : { language: 'en', t: text => String(text) };
  const t = (text, vars) => tr.t(text, vars);
  const esc = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const token = String(window.location.hash || '').replace(/^#/, '').trim();
  let view = null;
  let roleTitle = '';

  async function call(body) {
    let result;
    try { result = await fetch(FUNCTION_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: config.publishableKey || '' }, body: JSON.stringify(body) }); }
    catch (_) { throw new Error('Could not reach the server. Check your connection and try again.'); }
    let payload = {};
    try { payload = await result.json(); } catch (_) { /* stable fallback below */ }
    if (!result.ok) throw new Error(payload.error || 'Something went wrong. Please try again.');
    return payload;
  }

  function shell(inner) {
    const brand = window.NellioBrand;
    return `<div class="candidate-app"${brand && view && brand.style(view, { accents: true }) ? ` style="${esc(brand.style(view, { accents: true }))}"` : ''}>${brand ? brand.headerHtml(view, t('Nellio home')) : ''}${inner}<footer class="candidate-footer">${brand ? brand.footerHtml(t('A clearer way to hire')) : ''}</footer></div>`;
  }

  function renderLoading() {
    root.innerHTML = `<main class="interview-main"><section class="candidate-form-card interview-card"><p class="form-intro">${esc(t('Loading…'))}</p></section></main>`;
  }

  function renderInvalid(reason) {
    root.innerHTML = `<main class="invalid-screen"><section class="invalid-content"><div class="invalid-mark" aria-hidden="true">!</div><div class="eyebrow" style="margin-bottom:13px">${esc(t('Link unavailable'))}</div><h1>${esc(t(reason || 'This link was not found.'))}</h1><p>${esc(t('If you still need it, ask whoever sent you the link for a new one.'))}</p><a class="btn btn-primary" href="./">${esc(t('Back to Nellio'))}</a></section></main>`;
  }

  function renderDone() {
    const text = view.kind === 'candidate'
      ? t('Your answers were sent to the hiring team. You can close this page.')
      : t('The culture of {company} was saved. You can close this page.', { company: view.companyName || t('the company') });
    root.innerHTML = shell(`<main class="completion-screen culture-done"><section class="completion-content"><div class="completion-mark" aria-hidden="true">✓</div><h1>${esc(t('Thank you!'))}</h1><p>${esc(text)}</p></section></main>`);
    // The thank-you screen fills the page under the header, white, with the footer at the bottom (no grey band under it).
    root.querySelector('.candidate-app')?.classList.add('is-done');
  }

  function errorBox(message) {
    const box = root.querySelector('#culture-error');
    box.textContent = t(message || 'Something went wrong. Please try again.');
    box.hidden = false;
  }

  // ---- Answers kept in Nellio before: use them for this company or answer again
  function renderReuse() {
    const C = window.NellioCulture;
    const company = view.companyName || t('the company');
    const top = (view.previous.top || []).map(id => C && C.statement(id)).filter(Boolean);
    root.innerHTML = shell(`<main class="interview-main"><section class="candidate-form-card interview-card">
      <div class="job-kicker">${esc(t('Culture fit'))}</div>
      <h1 class="interview-title">${esc(t('You already answered this questionnaire'))}</h1>
      <p class="interview-intro">${esc(t('You answered this questionnaire on {date} and chose to keep your answers in Nellio. You can use them for this application or answer it again.', { date: dateText(view.previous.completedAt) }))}</p>
      ${top.length ? `<p class="form-intro">${esc(t('What mattered most to you:'))}</p><ul class="culture-top">${top.map(item => `<li>${esc(t(item.text))}</li>`).join('')}</ul>` : ''}
      <p class="form-intro">${esc(t('If you use them, your answers will be compared with the way {company} works and sent to its hiring team.', { company }))}</p>
      <p class="form-intro behavior-error" id="culture-error" hidden></p>
      <div class="behavior-choice">
        <button class="btn btn-primary" type="button" id="culture-reuse">${esc(t('Use my previous answers'))}</button>
        <button class="btn btn-quiet" type="button" id="culture-again">${esc(t('Answer again'))}</button>
      </div>
    </section></main>`);
    root.querySelector('#culture-again').addEventListener('click', renderIntro);
    root.querySelector('#culture-reuse').addEventListener('click', async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await call({ action: 'reuse', token });
        renderDone();
        window.scrollTo({ top: 0 });
      } catch (error) {
        button.disabled = false;
        errorBox(error.message);
      }
    });
  }

  // ---- Candidate, before sending: the optional consent to keep the answers
  function renderFinish(answers) {
    root.innerHTML = shell(`<main class="interview-main"><section class="candidate-form-card interview-card">
      <div class="job-kicker">${esc(t('Culture fit'))}</div>
      <h1 class="interview-title">${esc(t('Ready to send'))}</h1>
      <p class="interview-intro">${esc(t('Your answers will be sent to the hiring team of {company}.', { company: view.companyName || t('the company') }))}</p>
      <label class="behavior-consent"><input type="checkbox" id="culture-keep"> <span>${esc(t('Keep my answers in Nellio for 6 months to reuse them in other applications. Nellio keeps the order in which you sorted the statements, and you can ask for them to be deleted at any time.'))}</span></label>
      <p class="form-intro behavior-error" id="culture-error" hidden></p>
      <button class="btn btn-primary candidate-apply" type="button" id="culture-send">${esc(t('Send my answers'))}</button>
      <button class="candidate-back" type="button" id="culture-back">← ${esc(t('Back'))}</button>
    </section></main>`);
    root.querySelector('#culture-back').addEventListener('click', () => { view.progress = answers; renderFunnel(); });
    root.querySelector('#culture-send').addEventListener('click', async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await call({ action: 'submit', token, answers, keep: root.querySelector('#culture-keep').checked });
        renderDone();
        window.scrollTo({ top: 0 });
      } catch (error) {
        button.disabled = false;
        errorBox(error.message);
      }
    });
    window.scrollTo({ top: 0 });
  }

  function renderIntro() {
    const candidate = view.kind === 'candidate';
    const company = view.companyName || t('the company');
    const title = candidate ? t('How do you like to work?') : t('Describe the culture of {company}', { company });
    const greeting = candidate
      ? (view.candidateName ? t('Hi {name},', { name: view.candidateName }) : t('Hi,'))
      : (view.raterName ? t('Hi {name},', { name: view.raterName }) : t('Hi,'));
    const lines = candidate
      ? [t('As part of your application for {job}, {company} would like to know what matters most to you in a workplace.', { job: view.jobTitle || t('this job'), company }),
         t('You will sort 36 short statements in five quick steps. There are no right or wrong answers. It takes about 5 minutes.'),
         t('The hiring team sees how your answers compare with the way the company works, as a starting point for a conversation. It never decides anything on its own.')]
      : [t('You were invited to describe how {company} works today. You will sort 36 short statements in five quick steps. It takes about 5 minutes.', { company }),
         t('Your answers become the culture of {company} in Nellio, used to compare with what candidates value. A newer answer replaces this one.', { company })];
    root.innerHTML = shell(`<main class="interview-main"><section class="candidate-form-card interview-card">
      <div class="job-kicker">${esc(t('Culture fit'))}</div>
      <h1 class="interview-title">${esc(title)}</h1>
      ${candidate && view.jobTitle ? `<p class="form-intro">${esc(view.jobTitle)}</p>` : ''}
      <p class="interview-intro">${esc(greeting)}</p>
      ${lines.map(line => `<p class="interview-intro culture-line">${esc(line)}</p>`).join('')}
      ${candidate ? '' : `<div class="candidate-field"><label for="culture-role">${esc(t('Your role at {company} (optional)', { company }))}</label><input id="culture-role" type="text" maxlength="120" value="${esc(roleTitle)}"></div>`}
      <p class="form-intro">${esc(t('Your answers are saved as you go, so you can stop and come back with the same link until {date}.', { date: dateText(view.expiresAt) }))}</p>
      <button class="btn btn-primary candidate-apply" type="button" id="culture-start">${esc(t('Start'))}</button>
    </section></main>`);
    root.querySelector('#culture-start').addEventListener('click', () => {
      const role = root.querySelector('#culture-role');
      if (role) roleTitle = role.value.trim();
      renderFunnel();
    });
  }

  function dateText(iso) {
    try { return new Intl.DateTimeFormat(tr.language, { dateStyle: 'long' }).format(new Date(iso)); }
    catch (_) { return String(iso || '').slice(0, 10); }
  }

  function renderFunnel() {
    root.innerHTML = shell(`<main class="interview-main culture-main"><section class="candidate-form-card interview-card" id="culture-box"></section></main>`);
    window.NellioCultureFunnel.mount(root.querySelector('#culture-box'), {
      t,
      mode: view.kind === 'candidate' ? 'self' : 'company',
      companyName: view.companyName,
      itemOrder: view.itemOrder,
      progress: view.progress,
      onProgress: progress => { view.progress = progress; return call({ action: 'save', token, progress, roleTitle }); },
      onSubmit: async answers => {
        if (view.kind === 'candidate') {
          // all five steps are saved, so a reload comes back to the last step; the consent is asked on the next screen
          view.progress = answers;
          call({ action: 'save', token, progress: answers }).catch(() => { /* saving is best effort */ });
          renderFinish(answers);
          return;
        }
        await call({ action: 'submit', token, answers, roleTitle });
        renderDone();
        window.scrollTo({ top: 0 });
      }
    });
  }

  function render() {
    tr = I18N ? I18N.forLanguage(view.language) : tr;
    document.documentElement.lang = tr.language;
    document.title = `${t('Culture fit')} · ${view.companyName || 'Nellio'}`;
    if (view.state === 'completed') { renderDone(); return; }
    if (view.state === 'expired') { renderInvalid('This link has expired.'); return; }
    if (view.state !== 'invited' && view.state !== 'started') { renderInvalid('This link is no longer active.'); return; }
    roleTitle = view.roleTitle || '';
    const started = view.progress && Object.keys(view.progress).length > 0;
    if (started) renderFunnel();
    else if (view.kind === 'candidate' && view.previous) renderReuse();
    else renderIntro();
  }

  async function start() {
    if (!root) return;
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) { renderInvalid('This link was not found.'); return; }
    renderLoading();
    try { view = (await call({ action: 'get', token })).view; }
    catch (error) { renderInvalid(error.message); return; }
    render();
  }
  start();
})();
