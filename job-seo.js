// What search engines read on the public job page (plano-google-vagas.md, section 4; owner decisions 2026-12-18).
// A job listed on Google Jobs gets a canonical link and the JobPosting data (application/ld+json); any other job, a closed job or a
// broken link gets <meta name="robots" content="noindex">. The fixed HTML of apply.html never says noindex (Google would not read on).
// The JobPosting text goes in as JSON text, never as code ("<" is written as \u003c so it cannot close the script tag).
(function () {
  // Where Google Jobs is available (developers.google.com/search/docs/appearance/structured-data/job-posting, "Region availability",
  // read 2026-12-18): the listed countries plus all of Latin America, North America and Sub-Saharan Africa. Used for remote jobs open to
  // any country ("Global"), because applicantLocationRequirements needs at least one country and has no "worldwide".
  const GOOGLE_JOBS_COUNTRIES = [
    'BD', 'HK', 'IN', 'ID', 'JP', 'KZ', 'KG', 'MY', 'PK', 'PH', 'SG', 'LK', 'TW', 'TH', 'UZ', 'VN',
    'AT', 'BY', 'BE', 'DK', 'FR', 'DE', 'GR', 'IT', 'NL', 'PT', 'RU', 'ES', 'CH', 'GB',
    'DZ', 'BH', 'EG', 'IQ', 'JO', 'KW', 'LB', 'LY', 'MA', 'OM', 'PS', 'QA', 'SA', 'TN', 'AE',
    // Latin America
    'AR', 'BO', 'BR', 'CL', 'CO', 'CR', 'CU', 'DO', 'EC', 'SV', 'GT', 'HN', 'MX', 'NI', 'PA', 'PY', 'PE', 'PR', 'UY', 'VE',
    // North America
    'US', 'CA',
    // Sub-Saharan Africa
    'AO', 'BJ', 'BW', 'BF', 'BI', 'CV', 'CM', 'CF', 'TD', 'KM', 'CG', 'CD', 'CI', 'DJ', 'GQ', 'ER', 'SZ', 'ET', 'GA', 'GM', 'GH', 'GN',
    'GW', 'KE', 'LS', 'LR', 'MG', 'MW', 'ML', 'MR', 'MU', 'MZ', 'NA', 'NE', 'NG', 'RW', 'ST', 'SN', 'SC', 'SL', 'SO', 'ZA', 'SS', 'SD',
    'TZ', 'TG', 'UG', 'ZM', 'ZW'
  ];
  const SITE = 'https://nellio.app/';
  const LANGUAGES = ['en', 'pt-BR', 'es'];

  const normalize = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const clean = (value, max) => String(value == null ? '' : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
  const escHtml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // The ISO code of a country name written in English, Portuguese or Spanish (the job's "Current location" ends with the country,
  // in the language of whoever chose it). '' when unknown.
  function countryCode(name) {
    const geo = window.PathwayGeo;
    const key = normalize(name);
    if (!key || !geo) return '';
    for (const [code, english, extra] of geo.COUNTRIES) {
      if (normalize(english) === key || (extra && normalize(extra).split(' ').includes(key))) return code;
      for (const language of LANGUAGES) if (normalize(geo.countryDisplayName(code, language)) === key) return code;
    }
    return '';
  }
  const countryEnglish = code => (window.PathwayGeo && window.PathwayGeo.COUNTRY_BY_CODE.get(code)) || code;

  // "City, Region, Country" (or "City, Country") → a PostalAddress; null when no country can be read (Google needs addressCountry).
  function placeAddress(label) {
    const parts = String(label || '').split(',').map(part => part.trim()).filter(Boolean);
    if (!parts.length) return null;
    const country = countryCode(parts[parts.length - 1]);
    if (!country) return null;
    const address = { '@type': 'PostalAddress', addressCountry: country };
    if (parts.length >= 2) address.addressLocality = parts[0];
    if (parts.length >= 3) address.addressRegion = parts[1];
    return address;
  }

  function jobUrl(publishedFlowId) { return SITE + 'apply.html?id=' + encodeURIComponent(publishedFlowId); }

  // The JobPosting object, or null when the job cannot be described to Google (no title, no description or no place).
  function jobPosting(flow, publishedFlowId) {
    const C = window.PathwayCore;
    const title = clean(flow.jobTitle, 200).replace(/\s+/g, ' ');
    const text = clean(flow.jobDescription, 20000);
    const profile = flow.companyProfile && typeof flow.companyProfile === 'object' ? flow.companyProfile : {};
    const company = clean(profile.name || flow.companyName, 200);
    if (!title || !text || !company || !flow.publishedAt) return null;
    const data = {
      '@context': 'https://schema.org/',
      '@type': 'JobPosting',
      title,
      description: escHtml(text).replace(/\r?\n/g, '<br>'),
      datePosted: new Date(flow.publishedAt).toISOString(),
      hiringOrganization: { '@type': 'Organization', name: company },
      directApply: true,
      identifier: { '@type': 'PropertyValue', name: company, value: String(publishedFlowId) },
      url: jobUrl(publishedFlowId)
    };
    if (typeof profile.logoUrl === 'string' && /^https:\/\//.test(profile.logoUrl)) data.hiringOrganization.logo = profile.logoUrl;
    if (flow.workMode === 'remote') {
      const codes = C ? C.remoteCountriesOf(flow.remoteCountries) : [];
      const countries = codes.includes(C && C.REMOTE_GLOBAL) ? GOOGLE_JOBS_COUNTRIES : codes;
      if (!countries.length) return null;
      data.jobLocationType = 'TELECOMMUTE';
      data.applicantLocationRequirements = countries.map(code => ({ '@type': 'Country', name: countryEnglish(code) }));
    } else if (flow.workMode === 'onsite' || flow.workMode === 'hybrid') {
      // A hybrid job goes to Google as an on-site one, at its city (Google: do not mark as remote a job that is only partly from home).
      const address = placeAddress(flow.workLocation);
      if (!address) return null;
      data.jobLocation = { '@type': 'Place', address };
    } else {
      return null;
    }
    if (flow.closesAt) data.validThrough = new Date(flow.closesAt).toISOString();
    return data;
  }

  function setRobots(doc, value) {
    let meta = doc.head.querySelector('meta[name="robots"]');
    if (!value) { if (meta) meta.remove(); return; }
    if (!meta) { meta = doc.createElement('meta'); meta.name = 'robots'; doc.head.appendChild(meta); }
    meta.content = value;
  }

  // Called once the page knows the job (flow) or knows that the link does not work (flow = null).
  function apply(doc, flow, publishedFlowId) {
    doc.head.querySelectorAll('script[data-job-posting], link[rel="canonical"]').forEach(node => node.remove());
    const posting = flow && flow.googleJobs === true && !flow.closed ? jobPosting(flow, publishedFlowId) : null;
    if (!posting) { setRobots(doc, 'noindex'); return null; }
    setRobots(doc, '');
    const canonical = doc.createElement('link');
    canonical.rel = 'canonical';
    canonical.href = jobUrl(publishedFlowId);
    doc.head.appendChild(canonical);
    const script = doc.createElement('script');
    script.type = 'application/ld+json';
    script.setAttribute('data-job-posting', '');
    script.textContent = JSON.stringify(posting).replace(/</g, '\\u003c');
    doc.head.appendChild(script);
    return posting;
  }

  window.PathwayJobSeo = { GOOGLE_JOBS_COUNTRIES, countryCode, placeAddress, jobPosting, apply };
})();
