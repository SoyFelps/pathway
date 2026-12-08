/* Behavioral profile (plano-teste-comportamental.md): how a result is drawn, the same way on the candidate page (behavior.html) and in the
 * candidate panel of the hiring app. Needs behavior-statements.js (window.NellioBehavior).
 *
 * A result has, for each of the 7 spectra, a position from -100 (fully the left style) to +100 (fully the right style) and its band.
 * Styles are named as a STYLE ("Planned style"), never "you are Planned" (owner decision 2026-12-07).
 */
(function () {
  const esc = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  /** The style a band points to: { style, strong } or null when balanced. */
  function styleOf(spectrumKey, band) {
    const spectrum = window.NellioBehavior.spectrum(spectrumKey);
    if (!spectrum || !band || band === 'balanced') return null;
    return { style: band.startsWith('left') ? spectrum.left : spectrum.right, strong: band.endsWith('strong') };
  }

  function bandLabel(spectrumKey, band, t) {
    const found = styleOf(spectrumKey, band);
    if (!found) return t('Balanced');
    return found.strong ? t('{style} style (strong)', { style: t(found.style.label) }) : t('{style} style (light)', { style: t(found.style.label) });
  }

  /** One line per spectrum: left style, a track with a dot at the position, right style, and the band in words. */
  function barsHtml(spectra, t) {
    const B = window.NellioBehavior;
    return `<ul class="behavior-spectra">${B.SPECTRA.map(spectrum => {
      const item = (spectra || {})[spectrum.key];
      if (!item) return '';
      const percent = Math.max(0, Math.min(100, (Number(item.position) + 100) / 2));
      const side = String(item.band || '').startsWith('left') ? 'left' : String(item.band || '').startsWith('right') ? 'right' : '';
      return `<li>
        <span class="behavior-pole is-left${side === 'left' ? ' is-on' : ''}">${esc(t(spectrum.left.label))}</span>
        <span class="behavior-track" role="img" aria-label="${esc(bandLabel(spectrum.key, item.band, t))}"><span class="behavior-mid"></span><span class="behavior-dot" style="left:${percent}%"></span></span>
        <span class="behavior-pole is-right${side === 'right' ? ' is-on' : ''}">${esc(t(spectrum.right.label))}</span>
        <span class="behavior-band">${esc(bandLabel(spectrum.key, item.band, t))}</span>
      </li>`;
    }).join('')}</ul>`;
  }

  /** What the candidate reads: one short paragraph per spectrum (the style's text, or the balanced one). */
  function textsHtml(spectra, t) {
    const B = window.NellioBehavior;
    return `<div class="behavior-texts">${B.SPECTRA.map(spectrum => {
      const item = (spectra || {})[spectrum.key];
      if (!item) return '';
      const found = styleOf(spectrum.key, item.band);
      const title = found ? t('{style} style', { style: t(found.style.label) }) : `${t(spectrum.label)}: ${t('Balanced')}`;
      return `<p><strong>${esc(title)}.</strong> ${esc(t(found ? found.style.profile : B.BALANCED.profile))}</p>`;
    }).join('')}</div>`;
  }

  /** What the team gets: one interview question for each STRONG style (it helps to learn the other side). */
  function questionsOf(spectra) {
    const B = window.NellioBehavior;
    return B.SPECTRA.map(spectrum => {
      const found = styleOf(spectrum.key, ((spectra || {})[spectrum.key] || {}).band);
      return found && found.strong ? { style: found.style.label, question: found.style.question } : null;
    }).filter(Boolean);
  }

  window.NellioBehaviorProfile = { styleOf, bandLabel, barsHtml, textsHtml, questionsOf };
}());
