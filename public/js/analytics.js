// Google Analytics 4 (G-YVY99NJT56): counts visits and leads so we know what works.
// Privacy rules:
//  - Nothing loads until the visitor taps "Allow". "No thanks" means no Google script at all.
//  - Only the page name is sent: no names, emails, phone numbers, locations, SOS or Khoj details,
//    no query strings except utm_* campaign tags, and never tracking-link tokens.
//  - Google Signals and ad personalisation are off.
(() => {
  const ID = 'G-YVY99NJT56';
  const KEY = 'bb_analytics';
  const isApp = typeof window.BB_APP_BUILD === 'string';
  const enabled = isApp || /(^|\.)betibachao24x7\.com$/.test(location.hostname) || window.BB_ANALYTICS_TEST === true;
  const platform = isApp ? 'Android app' : 'Website';
  const EVENTS = ['sign_up', 'login', 'partner_form_submit', 'contact_submit', 'app_download_click', 'volunteer_interest'];
  const SAFE_PARAMS = ['method', 'role', 'topic', 'kind'];
  let loaded = false;

  const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const save = (v) => { try { localStorage.setItem(KEY, v); } catch { /* storage blocked */ } };

  function pageLocation() {
    const keep = new URLSearchParams();
    for (const [k, v] of new URLSearchParams(location.search)) if (/^utm_[a-z]+$/.test(k)) keep.set(k, v.slice(0, 100));
    let path = location.pathname;
    if (/^\/[ts]\//.test(path)) path = '/track'; // never send tracking tokens
    if (isApp) path = path.replace(/index\.html$/, '');
    const seg = (location.hash.match(/^#\/([a-z-]+)/) || [])[1];
    const q = keep.toString();
    return `https://betibachao24x7.com${path}${q ? '?' + q : ''}${seg ? '#/' + seg : ''}`;
  }

  function gtag() { window.dataLayer.push(arguments); }

  function load() {
    if (loaded || !enabled) return;
    loaded = true;
    window.dataLayer = window.dataLayer || [];
    gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    gtag('js', new Date());
    gtag('config', ID, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false, content_group: platform });
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
    document.head.appendChild(s);
    page();
  }

  function page() {
    if (!loaded) return;
    gtag('event', 'page_view', { page_location: pageLocation(), page_title: document.title, content_group: platform });
  }

  function event(name, params = {}) {
    if (!loaded || !EVENTS.includes(name)) return;
    const p = { content_group: platform };
    for (const k of SAFE_PARAMS) if (typeof params[k] === 'string') p[k] = params[k].slice(0, 40);
    gtag('event', name, p);
  }

  function hideBanner() { document.getElementById('bb-consent')?.remove(); }

  function choose(v) {
    save(v);
    hideBanner();
    if (v === 'yes') load();
    else if (loaded) location.reload(); // switching off: reload so no Google script stays in the page
  }

  function banner() {
    if (!enabled || read() || document.getElementById('bb-consent')) return;
    const privacy = isApp ? 'privacy.html#analytics' : '/privacy#analytics';
    const el = document.createElement('section');
    el.id = 'bb-consent';
    el.className = 'consent-bar';
    el.setAttribute('aria-label', 'Analytics choice');
    el.innerHTML = `<p>May we count visits with Google Analytics to improve Beti Bachao? We never share your name, number, location or any SOS details. <a href="${privacy}">Learn more</a></p><div class="consent-actions"><button type="button" class="btn btn-primary" data-consent="yes">Allow</button><button type="button" class="btn btn-secondary" data-consent="no">No thanks</button></div>`;
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-consent]'); if (b) choose(b.dataset.consent); });
    document.body.appendChild(el);
  }

  window.BBAnalytics = {
    enabled, banner, hideBanner, event, page,
    choice: () => read(),
    set: (on) => choose(on ? 'yes' : 'no'),
  };

  if (read() === 'yes') load();
  window.addEventListener('hashchange', page);
  // Website pages ask straight away; the app screen asks only on its sign-in pages (see app.js).
  if (!document.querySelector('script[data-app-shell]')) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', banner); else banner();
  }
})();
