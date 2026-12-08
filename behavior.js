/* The behavioral profile page (behavior.html; plano-teste-comportamental.md). Opened from an e-mail, no sign-in: the secret after the # is
 * the key. The candidate weighs 46 pairs of statements on a 5-point bar (1 = much the one on the left ... 5 = much the one on the right),
 * one pair per screen, in their own order and sides (given by the server). Answers are saved as they go; at the end the candidate may tick
 * "keep my profile in Nellio for 6 months" and sees their own profile (never the coherence note or the interview questions).
 * If the candidate kept a profile earlier (6 months), the page first offers "use this result" or "take it again".
 * Every text follows the language of the job (given by the server), like the culture fit and interview pages. */
(function () {
  const I18N = window.PathwayI18n;
  const B = window.NellioBehavior;
  const P = window.NellioBehaviorProfile;
  const config = window.PATHWAY_SUPABASE_CONFIG || {};
  const FUNCTION_URL = `${String(config.url || '').replace(/\/$/, '')}/functions/v1/behavior-test`;
  const root = document.getElementById('behavior-app');
  let tr = I18N ? I18N.forLanguage(I18N.language) : { language: 'en', t: text => String(text) };
  const t = (text, vars) => tr.t(text, vars);
  const esc = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const token = String(window.location.hash || '').replace(/^#/, '').trim();
  const HINT_AFTER_MS = 20000;
  const SCALE = [
    { value: 1, label: 'Much more the left one' },
    { value: 2, label: 'A bit more the left one' },
    { value: 3, label: 'Both equally' },
    { value: 4, label: 'A bit more the right one' },
    { value: 5, label: 'Much more the right one' }
  ];
  let view = null;
  let answers = {};
  let index = 0;
  let hintTimer = null;
  let keyHandler = null;
  let saving = Promise.resolve();
  // A copy of the answers in this tab only (gone when the tab closes): a reload right after an answer may reach the server before
  // the last save does, so the page joins this copy with the server's.
  const LOCAL_KEY = `nellio-behavior-${token.slice(0, 12)}`;
  function readLocal() { try { return JSON.parse(sessionStorage.getItem(LOCAL_KEY) || '{}') || {}; } catch (_) { return {}; } }
  function writeLocal() { try { sessionStorage.setItem(LOCAL_KEY, JSON.stringify(answers)); } catch (_) { /* storage blocked: the server copy is enough */ } }
  function clearLocal() { try { sessionStorage.removeItem(LOCAL_KEY); } catch (_) { /* nothing to clear */ } }
  let unsaved = null; // the newest set of answers not yet confirmed by the server
  let saveLoop = null;

  // Answers are saved in the background. Only the NEWEST set is ever sent (each save holds every answer), so a fast candidate never
  // builds a queue; a failed save stays as unsaved and goes with the next answer, or when the page is closed.
  function queueSave(progress) {
    unsaved = progress;
    if (saveLoop) return;
    saveLoop = (async () => {
      while (unsaved) {
        const sending = unsaved;
        unsaved = null;
        try { await call({ action: 'save', token, progress: sending }); }
        catch (_) { if (!unsaved) unsaved = sending; break; }
      }
      saveLoop = null;
    })();
    saving = saveLoop;
  }

  // Closing or reloading the page while a save is pending: one last request that the browser finishes on its own.
  window.addEventListener('pagehide', () => {
    if (!unsaved && !saveLoop) return;
    const progress = { ...answers };
    if (!Object.keys(progress).length) return;
    try {
      fetch(FUNCTION_URL, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', apikey: config.publishableKey || '' }, body: JSON.stringify({ action: 'save', token, progress }) });
    } catch (_) { /* nothing more can be done while the page closes */ }
  });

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
    return `<div class="candidate-app"${brand && view && brand.style(view) ? ` style="${esc(brand.style(view))}"` : ''}>${brand ? brand.headerHtml(view, t('Nellio home')) : ''}${inner}<footer class="candidate-footer">${brand ? brand.footerHtml(t('A clearer way to hire')) : ''}</footer></div>`;
  }
  function card(inner, extra = '') {
    return shell(`<main class="interview-main behavior-main"><section class="candidate-form-card interview-card ${extra}">${inner}</section></main>`);
  }
  function dateText(iso) {
    try { return new Intl.DateTimeFormat(tr.language, { dateStyle: 'long' }).format(new Date(iso)); }
    catch (_) { return String(iso || '').slice(0, 10); }
  }
  function stopTimers() {
    clearTimeout(hintTimer);
    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    keyHandler = null;
  }

  function renderLoading() {
    root.innerHTML = `<main class="interview-main"><section class="candidate-form-card interview-card"><p class="form-intro">${esc(t('Loading…'))}</p></section></main>`;
  }

  function renderInvalid(reason) {
    stopTimers();
    root.innerHTML = `<main class="invalid-screen"><section class="invalid-content"><div class="invalid-mark" aria-hidden="true">!</div><div class="eyebrow" style="margin-bottom:13px">${esc(t('Link unavailable'))}</div><h1>${esc(t(reason || 'This link was not found.'))}</h1><p>${esc(t('If you still need it, ask whoever sent you the link for a new one.'))}</p><a class="btn btn-primary" href="./">${esc(t('Back to Nellio'))}</a></section></main>`;
  }

  // ---- The profile (end of the test, or the link opened again within 7 days)
  function renderProfile() {
    stopTimers();
    const company = view.companyName || t('the company');
    const reused = view.reusedFromCompletedAt
      ? `<p class="form-intro">${esc(t('Result reused from a questionnaire taken on {date}.', { date: dateText(view.reusedFromCompletedAt) }))}</p>` : '';
    root.innerHTML = card(`
      <div class="job-kicker">${esc(t('Behavioral profile'))}</div>
      <h1 class="interview-title">${esc(t('Your work style profile'))}</h1>
      <p class="interview-intro">${esc(t('Thank you! Your result was sent to {company}. Here is what your answers say about how you like to work.', { company }))}</p>
      ${reused}
      ${P.barsHtml(view.profile.spectra, t)}
      ${P.textsHtml(view.profile.spectra, t)}
      <p class="form-intro behavior-note">${esc(t('This profile shows preferences you described yourself. No style is better than another.'))}</p>
      <div class="behavior-actions no-print"><button class="btn btn-quiet" type="button" id="behavior-print">${esc(t('Print or save as PDF'))}</button></div>
    `, 'behavior-profile-card');
    root.querySelector('#behavior-print').addEventListener('click', () => window.print());
    window.scrollTo({ top: 0 });
  }

  // ---- A profile kept in Nellio before: use it or take the test again
  function renderReuse() {
    const company = view.companyName || t('the company');
    root.innerHTML = card(`
      <div class="job-kicker">${esc(t('Behavioral profile'))}</div>
      <h1 class="interview-title">${esc(t('You already took this questionnaire'))}</h1>
      <p class="interview-intro">${esc(t('You took this questionnaire on {date} and chose to keep your profile in Nellio. You can use that result for this application or answer it again.', { date: dateText(view.previous.completedAt) }))}</p>
      ${P.barsHtml(view.previous.profile.spectra, t)}
      <p class="form-intro">${esc(t('If you use it, the result will be sent to {company}.', { company }))}</p>
      <p class="form-intro behavior-error" id="behavior-error" hidden></p>
      <div class="behavior-choice">
        <button class="btn btn-primary" type="button" id="behavior-reuse">${esc(t('Use this result'))}</button>
        <button class="btn btn-quiet" type="button" id="behavior-again">${esc(t('Answer again'))}</button>
      </div>
    `);
    root.querySelector('#behavior-again').addEventListener('click', renderIntro);
    root.querySelector('#behavior-reuse').addEventListener('click', async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        view = (await call({ action: 'reuse', token })).view;
        clearLocal();
        renderProfile();
      } catch (error) {
        button.disabled = false;
        const box = root.querySelector('#behavior-error');
        box.textContent = t(error.message);
        box.hidden = false;
      }
    });
  }

  function renderIntro() {
    const company = view.companyName || t('the company');
    const greeting = view.candidateName ? t('Hi {name},', { name: view.candidateName }) : t('Hi,');
    root.innerHTML = card(`
      <div class="job-kicker">${esc(t('Behavioral profile'))}</div>
      <h1 class="interview-title">${esc(t('What is your work style?'))}</h1>
      ${view.jobTitle ? `<p class="form-intro">${esc(view.jobTitle)}</p>` : ''}
      <p class="interview-intro">${esc(greeting)}</p>
      <p class="interview-intro behavior-line">${esc(t('As part of your application for {job}, {company} would like to know your work style.', { job: view.jobTitle || t('this job'), company }))}</p>
      <p class="interview-intro behavior-line">${esc(t('You will see {count} pairs of statements. For each pair, show which one sounds more like you, from “much more the left one” to “much more the right one”. Both sides are positive: there are no right or wrong answers. It takes about 8 minutes.', { count: B.PAIRS.length }))}</p>
      <p class="interview-intro behavior-line">${esc(t('At the end you see your own profile. The hiring team sees the same styles, as a starting point for a conversation. It never decides anything on its own.'))}</p>
      <p class="form-intro">${esc(t('Your answers are saved as you go, so you can stop and come back with the same link until {date}.', { date: dateText(view.expiresAt) }))}</p>
      <button class="btn btn-primary candidate-apply" type="button" id="behavior-start">${esc(t('Start'))}</button>
    `);
    root.querySelector('#behavior-start').addEventListener('click', () => { index = firstUnanswered(); renderPair(); });
  }

  function firstUnanswered() {
    const at = view.itemOrder.findIndex(item => !answers[item.id]);
    return at === -1 ? view.itemOrder.length : at;
  }

  // ---- One pair per screen
  function renderPair() {
    stopTimers();
    if (index >= view.itemOrder.length) { renderFinish(); return; }
    const item = view.itemOrder[index];
    const pair = B.pair(item.id);
    const [leftText, rightText] = item.s ? [pair.right, pair.left] : [pair.left, pair.right];
    const total = view.itemOrder.length;
    const percent = Math.round((index / total) * 100);
    const chosen = answers[item.id] || 0;
    root.innerHTML = card(`
      <div class="question-progress"><span>${esc(t('Pair {number} of {total}', { number: index + 1, total }))}</span><div class="progress-track"><div class="progress-fill" style="width:${percent}%"></div></div></div>
      <h1 class="behavior-heading">${esc(t('Which sounds more like you?'))}</h1>
      <div class="behavior-pair">
        <p class="behavior-statement is-left${chosen && chosen < 3 ? ' is-picked' : ''}">${esc(t(leftText))}</p>
        <p class="behavior-statement is-right${chosen > 3 ? ' is-picked' : ''}">${esc(t(rightText))}</p>
      </div>
      <div class="behavior-scale" role="radiogroup" aria-label="${esc(t('Which sounds more like you?'))}">
        ${SCALE.map(step => `<button type="button" class="behavior-step is-${step.value}${chosen === step.value ? ' is-checked' : ''}" role="radio" aria-checked="${chosen === step.value}" data-value="${step.value}" title="${esc(t(step.label))}"><span class="behavior-step-dot" aria-hidden="true"></span><span class="behavior-step-label">${esc(t(step.label))}</span></button>`).join('')}
      </div>
      <p class="behavior-hint" id="behavior-hint" hidden>${esc(t('Go with your first instinct.'))}</p>
      <div class="behavior-nav">
        ${index > 0 ? `<button class="candidate-back" type="button" id="behavior-back">← ${esc(t('Back'))}</button>` : '<span></span>'}
        ${chosen ? `<button class="candidate-back" type="button" id="behavior-next">${esc(t('Next'))} →</button>` : '<span></span>'}
      </div>
    `);
    root.querySelectorAll('.behavior-step').forEach(button => button.addEventListener('click', () => choose(Number(button.dataset.value))));
    root.querySelector('#behavior-back')?.addEventListener('click', () => { index -= 1; renderPair(); });
    root.querySelector('#behavior-next')?.addEventListener('click', () => { index += 1; renderPair(); });
    hintTimer = setTimeout(() => { const hint = root.querySelector('#behavior-hint'); if (hint) hint.hidden = false; }, HINT_AFTER_MS);
    keyHandler = event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (/^[1-5]$/.test(event.key)) { event.preventDefault(); choose(Number(event.key)); }
    };
    document.addEventListener('keydown', keyHandler);
  }

  function choose(value) {
    const item = view.itemOrder[index];
    if (!item) return;
    answers[item.id] = value;
    writeLocal();
    queueSave({ ...answers });
    root.querySelectorAll('.behavior-step').forEach(button => button.classList.toggle('is-checked', Number(button.dataset.value) === value));
    stopTimers();
    setTimeout(() => { index += 1; renderPair(); window.scrollTo({ top: 0 }); }, 180);
  }

  // ---- Before sending: the optional consent to keep the profile
  function renderFinish() {
    stopTimers();
    root.innerHTML = card(`
      <div class="question-progress"><span>${esc(t('All pairs answered'))}</span><div class="progress-track"><div class="progress-fill" style="width:100%"></div></div></div>
      <h1 class="behavior-heading">${esc(t('Ready to send'))}</h1>
      <p class="interview-intro">${esc(t('Send your answers to see your profile.'))}</p>
      <label class="behavior-consent"><input type="checkbox" id="behavior-keep"> <span>${esc(t('Keep my profile in Nellio for 6 months to reuse it in other applications. Nellio keeps only the result, never your answers, and you can ask for it to be deleted at any time.'))}</span></label>
      <p class="form-intro behavior-error" id="behavior-error" hidden></p>
      <button class="btn btn-primary candidate-apply" type="button" id="behavior-send">${esc(t('Send my answers'))}</button>
      <button class="candidate-back" type="button" id="behavior-back">← ${esc(t('Back'))}</button>
    `);
    root.querySelector('#behavior-back').addEventListener('click', () => { index = view.itemOrder.length - 1; renderPair(); });
    root.querySelector('#behavior-send').addEventListener('click', async event => {
      const button = event.currentTarget;
      button.disabled = true;
      const missing = firstUnanswered();
      if (missing < view.itemOrder.length) { index = missing; renderPair(); return; }
      try {
        await saving;
        view = (await call({ action: 'submit', token, answers, keep: root.querySelector('#behavior-keep').checked })).view;
        clearLocal();
        renderProfile();
      } catch (error) {
        button.disabled = false;
        const box = root.querySelector('#behavior-error');
        box.textContent = t(error.message);
        box.hidden = false;
      }
    });
    window.scrollTo({ top: 0 });
  }

  function render() {
    tr = I18N ? I18N.forLanguage(view.language) : tr;
    document.documentElement.lang = tr.language;
    document.title = `${t('Behavioral profile')} · ${view.companyName || 'Nellio'}`;
    if (view.state !== 'invited' && view.state !== 'started') clearLocal();
    if (view.state === 'completed' && view.profile) { renderProfile(); return; }
    if (view.state === 'completed') { renderInvalid('You already sent your answers. Thank you!'); return; }
    if (view.state === 'expired') { renderInvalid('This link has expired.'); return; }
    if (view.state !== 'invited' && view.state !== 'started') { renderInvalid('This link is no longer active.'); return; }
    const known = new Set(B.PAIRS.map(pair => pair.id));
    if (!Array.isArray(view.itemOrder) || view.itemOrder.length !== B.PAIRS.length || !view.itemOrder.every(item => known.has(item.id))) { renderInvalid('This link is no longer active.'); return; }
    answers = {};
    for (const [id, value] of Object.entries(view.progress || {})) if (known.has(id) && value >= 1 && value <= 5) answers[id] = value;
    let fromTab = false;
    for (const [id, value] of Object.entries(readLocal())) {
      if (known.has(id) && Number.isInteger(value) && value >= 1 && value <= 5 && answers[id] !== value) { answers[id] = value; fromTab = true; }
    }
    if (fromTab) queueSave({ ...answers });
    if (Object.keys(answers).length) { index = firstUnanswered(); renderPair(); return; }
    if (view.previous && view.previous.profile) { renderReuse(); return; }
    renderIntro();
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
