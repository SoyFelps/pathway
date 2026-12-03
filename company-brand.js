/* The company look of the candidate-side pages (apply.html since 2026-12-03, interview.html and meeting.html): the header shows the company logo (or its name in text)
   followed by "Powered by Nellio", and the primary buttons take the company's primary colour. A job with no company, or a company with no
   colour, keeps the Nellio green. Owner decision, 2026-12-03. The server sends the logo address and the colour (#rrggbb) of the company. */
(function () {
  const esc = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function safeLogo(value) {
    try {
      const url = new URL(value);
      const supabase = new URL(window.PATHWAY_SUPABASE_CONFIG?.url || '');
      return url.protocol === 'https:' && url.origin === supabase.origin && url.pathname.startsWith('/storage/v1/object/public/company-logos/') ? url.href : '';
    } catch (_) { return ''; }
  }
  const channel = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const luminance = hex => 0.2126 * lin(channel(hex, 0)) + 0.7152 * lin(channel(hex, 1)) + 0.0722 * lin(channel(hex, 2));
  const darken = (hex, amount) => '#' + [0, 1, 2].map(i => Math.round(channel(hex, i) * (1 - amount)).toString(16).padStart(2, '0')).join('');

  const mix = (hex, other, amount) => '#' + [0, 1, 2].map(i => Math.round(channel(hex, i) * (1 - amount) + channel(other, i) * amount).toString(16).padStart(2, '0')).join('');
  const rgba = (hex, alpha) => `rgba(${channel(hex, 0)},${channel(hex, 1)},${channel(hex, 2)},${alpha})`;
  /** The colour for thin things on a white page (progress bar, borders, icons): a pale brand colour is darkened until it keeps about 3:1 contrast. */
  function accent(color) {
    let out = color;
    for (let i = 0; i < 12 && luminance(out) > 0.3; i++) out = darken(out, 0.08);
    return out;
  }

  /** Inline style for the page root: the primary button colour, its hover and a readable text colour (a pale brand colour gets dark text).
      options.accents (the public job page): also repaints the highlights (focus, progress bar, selected answer, icons) with the company colour. */
  function style(view, options) {
    const color = /^#[0-9a-fA-F]{6}$/.test(String(view?.brandColor || '')) ? String(view.brandColor).toLowerCase() : '';
    if (!color) return '';
    let css = `--fill:${color};--fill-deep:${darken(color, 0.18)};--brand-on:${luminance(color) > 0.4 ? '#17251e' : '#ffffff'}`;
    if (options && options.accents) {
      const strong = accent(color);
      css += `;--green:${strong};--green-mid:${strong};--green-focus:${strong};--green-selected:${strong};--green-text:${strong};--green-soft:${strong}`
        + `;--green-line:${mix(strong, '#ffffff', 0.45)};--green-hover:${mix(strong, '#ffffff', 0.6)};--tint:${mix(strong, '#ffffff', 0.9)}`
        + `;--ring-soft:${rgba(strong, 0.14)};--ring:${rgba(strong, 0.35)}`;
    }
    return css;
  }

  /** The header: before the page has loaded, the Nellio logo; after, the company logo (or its name) and "Powered by Nellio". */
  function headerHtml(view, nellioLabel, note, powered) {
    if (!view) return `<header class="candidate-header"><div class="candidate-header-brands"><a class="brand" href="./" aria-label="${esc(nellioLabel)}"><img class="brand-logo" src="brand/nellio-logo.svg" alt="Nellio"></a></div>${note ? `<span class="candidate-header-note">${esc(note)}</span>` : ''}</header>`;
    const name = esc(view.companyName || '');
    const logo = safeLogo(view.brandLogoUrl);
    const mark = logo ? `<img class="candidate-header-logo" src="${esc(logo)}" alt="${name}">` : `<span class="candidate-header-company">${name}</span>`;
    return `<header class="candidate-header"><div class="candidate-header-brands">${mark}<span class="candidate-header-divider" aria-hidden="true"></span><span class="candidate-powered">${esc(powered || 'Powered by Nellio')}</span></div>${note ? `<span class="candidate-header-note">${esc(note)}</span>` : ''}</header>`;
  }

  /** The footer: "Powered by Nellio" (never translated; Nellio opens nellio.app in a NEW tab, the page stays open) and the slogan the page passes already translated. */
  function footerHtml(slogan) {
    return 'Powered by <a href="https://nellio.app" target="_blank" rel="noopener">Nellio</a>' + (slogan ? ' · ' + esc(slogan) : '');
  }

  window.NellioBrand = { style, headerHtml, footerHtml };
})();
