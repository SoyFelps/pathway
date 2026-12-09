/* The culture fit "funnel" (plano-fit-cultural.md): the same exercise for a candidate (mode 'self': what matters to you) and for a person who
 * describes a company (mode 'company': how the company works). Used by the public page culture.html (culture.js) and by the hiring app when
 * someone answers the culture of a company themselves (builder.js). Needs culture-statements.js (window.NellioCulture).
 *
 *   NellioCultureFunnel.mount(element, { t, mode, companyName, itemOrder, progress, onProgress(progress), onSubmit(funnel) })
 *
 * Five steps: 12 most, 6 of those, 3 of those; then from the 24 left the 6 least, 3 of those. A step is kept only with the exact count.
 * Going back keeps the picks; changing an earlier step drops the later ones (they were chosen from the old list). onProgress gets the steps
 * finished so far (the page saves them); onSubmit gets all five and may throw an Error whose message is shown (already translated or not).
 */
(function () {
  const esc = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const HEADINGS = {
    self: {
      most12: 'Which 12 of these matter most to you at work?',
      most6: 'Of these 12, keep the 6 that matter most.',
      most3: 'And now the 3 that matter most of all.',
      least6: 'From the ones left, choose the 6 that matter least to you.',
      least3: 'And now the 3 that matter least of all.'
    },
    company: {
      most12: 'Which 12 of these best describe how {company} works today?',
      most6: 'Of these 12, keep the 6 that describe it best.',
      most3: 'And now the 3 that describe it best of all.',
      least6: 'From the ones left, choose the 6 that describe {company} least.',
      least3: 'And now the 3 that describe it least of all.'
    }
  };
  // On the two "least" steps the word least (pt/es "menos") is shown in red, so nobody keeps choosing what matters MOST by habit.
  // The company name is put in only afterwards, so a name holding that word is never marked.
  function headingHtml(text, step, t) {
    const html = esc(text);
    if (step.side !== 'least') return html;
    const word = t('least').replace(/[^\p{L}]/gu, '');
    if (!word) return html;
    return html.replace(new RegExp('(^|[^\\p{L}])(' + word + ')(?!\\p{L})', 'iu'), '$1<span class="culture-least">$2</span>');
  }
  const HINT_SELF = 'There are no right or wrong answers. Think about what is true for you, not what sounds best.';
  const HINT_COMPANY = 'Describe how things really are today, not how you would like them to be.';

  function mount(element, options) {
    const C = window.NellioCulture;
    const t = options.t || (text => String(text));
    const mode = options.mode === 'company' ? 'company' : 'self';
    const company = options.companyName || t('the company');
    const known = new Set(C.STATEMENTS.map(item => item.id));
    const order = (Array.isArray(options.itemOrder) && options.itemOrder.length === C.STATEMENTS.length && options.itemOrder.every(id => known.has(id)))
      ? options.itemOrder.slice() : C.STATEMENTS.map(item => item.id);
    const answered = {};
    for (const step of C.STEPS) {
      const picks = options.progress && options.progress[step.key];
      if (!Array.isArray(picks) || picks.length !== step.count) break;
      answered[step.key] = picks.slice();
    }
    const drafts = {};
    let index = Math.min(C.STEPS.findIndex(step => !answered[step.key]) === -1 ? C.STEPS.length - 1 : C.STEPS.findIndex(step => !answered[step.key]), C.STEPS.length - 1);
    let busy = false;
    let error = '';

    function optionsOf(step) {
      if (step.from === 'all') return order;
      if (step.from === 'rest') { const most = new Set(answered.most12 || []); return order.filter(id => !most.has(id)); }
      const source = new Set(answered[step.from] || []);
      return order.filter(id => source.has(id));
    }

    function render() {
      const step = C.STEPS[index];
      const list = optionsOf(step);
      const allowed = new Set(list);
      const picks = (drafts[step.key] || answered[step.key] || []).filter(id => allowed.has(id));
      drafts[step.key] = picks;
      const full = picks.length >= step.count;
      const percent = Math.round((index / C.STEPS.length) * 100);
      const last = index === C.STEPS.length - 1;
      element.innerHTML = `<div class="culture-funnel">
        <div class="question-progress"><span>${esc(t('Step {step} of {total}', { step: index + 1, total: C.STEPS.length }))}</span><div class="progress-track"><div class="progress-fill" style="width:${percent}%"></div></div></div>
        <h2 class="culture-heading">${headingHtml(t(HEADINGS[mode][step.key], { company: '{company}' }), step, t).replace('{company}', esc(company))}</h2>
        ${index === 0 ? `<p class="form-intro">${esc(t(mode === 'self' ? HINT_SELF : HINT_COMPANY))}</p>` : ''}
        <p class="culture-count${full ? ' is-full' : ''}" aria-live="polite">${esc(t('{count} of {total} chosen', { count: picks.length, total: step.count }))}</p>
        <div class="answer-area culture-options">${list.map(id => {
          const item = C.statement(id);
          const checked = picks.includes(id);
          return `<label class="answer-option culture-option${checked ? ' is-checked' : ''}${!checked && full ? ' is-off' : ''}"><input type="checkbox" value="${esc(id)}"${checked ? ' checked' : ''}${!checked && full ? ' disabled' : ''}><span>${esc(t(item.text))}</span></label>`;
        }).join('')}</div>
        ${error ? `<p class="interview-error" role="alert">${esc(error)}</p>` : ''}
        <div class="question-actions culture-actions">
          ${index > 0 ? `<button class="candidate-back" type="button" data-culture="back">← ${esc(t('Back'))}</button>` : '<span></span>'}
          <button class="btn btn-primary" type="button" data-culture="next"${full && !busy ? '' : ' disabled'}>${esc(t(last ? 'Send answers' : 'Continue'))}</button>
        </div>
      </div>`;
      element.querySelectorAll('.culture-option input').forEach(input => input.addEventListener('change', () => {
        const current = drafts[step.key];
        if (input.checked) { if (current.length < step.count && !current.includes(input.value)) current.push(input.value); }
        else drafts[step.key] = current.filter(id => id !== input.value);
        error = '';
        const scroll = window.scrollY;
        render();
        window.scrollTo(0, scroll);
      }));
      const back = element.querySelector('[data-culture="back"]');
      if (back) back.addEventListener('click', () => { if (busy) return; error = ''; index--; render(); top(); });
      element.querySelector('[data-culture="next"]').addEventListener('click', next);
    }

    function top() {
      const box = element.getBoundingClientRect();
      if (box.top < 0) window.scrollTo({ top: window.scrollY + box.top - 16, behavior: 'smooth' });
      const scroller = element.closest('.modal-body, .modal');
      if (scroller) scroller.scrollTop = 0;
    }

    async function next() {
      if (busy) return;
      const step = C.STEPS[index];
      const picks = drafts[step.key] || [];
      if (picks.length !== step.count) return;
      const before = answered[step.key];
      const changed = !before || before.length !== picks.length || before.some(id => !picks.includes(id));
      answered[step.key] = picks.slice();
      if (changed) for (const later of C.STEPS.slice(index + 1)) { delete answered[later.key]; delete drafts[later.key]; }
      if (index < C.STEPS.length - 1) {
        index++;
        error = '';
        render();
        top();
        if (options.onProgress) Promise.resolve().then(() => options.onProgress({ ...answered })).catch(() => { /* saving is best effort */ });
        return;
      }
      busy = true; error = '';
      render();
      try {
        await options.onSubmit({ ...answered });
      } catch (failure) {
        busy = false;
        error = t((failure && failure.message) || 'Something went wrong. Please try again.');
        render();
      }
    }

    render();
    return { destroy() { element.innerHTML = ''; } };
  }

  window.NellioCultureFunnel = { mount, HEADINGS, HINT_SELF, HINT_COMPANY };
}());
