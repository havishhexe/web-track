(function () {
  const SITE_ID = document.currentScript.getAttribute('data-site-id') || 'default';
  const ENDPOINT = '/api/collect';
  const SESSION_KEY = '_wt_session_id';
  const FLUSH_INTERVAL = 3000;
  const MAX_BATCH = 20;

  // ---- session id (persists per tab via sessionStorage) ----
  function getSessionId() {
    let id = sessionStorage.getItem(SESSION_KEY);
    if (!id) {
      id = 'sess_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      sessionStorage.setItem(SESSION_KEY, id);
    }
    return id;
  }
  const sessionId = getSessionId();

  // ---- event queue ----
  let queue = [];

  function push(event) {
    queue.push(Object.assign({
      ts: Date.now(),
      url: location.href,
      path: location.pathname
    }, event));
    if (queue.length >= MAX_BATCH) flush();
  }

  function flush(useBeacon) {
    if (queue.length === 0) return;
    const payload = JSON.stringify({ siteId: SITE_ID, sessionId, events: queue });
    queue = [];

    if (useBeacon && navigator.sendBeacon) {
      const blob = new Blob([payload], { type: 'application/json' });
      navigator.sendBeacon(ENDPOINT, blob);
    } else {
      fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true
      }).catch(() => {});
    }
  }

  // ---- page view ----
  push({ type: 'pageview' });

  // ---- clicks ----
  document.addEventListener('click', function (e) {
    const el = e.target;
    const label = el.id ? '#' + el.id
      : el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0]
      : el.tagName.toLowerCase();
    push({
      type: 'click',
      x: e.pageX,
      y: e.pageY,
      vpW: window.innerWidth,
      target: label
    });
  }, true);

  // ---- scroll depth (max % reached, sampled) ----
  let maxScroll = 0;
  let scrollTimer = null;
  window.addEventListener('scroll', function () {
    const doc = document.documentElement;
    const scrollable = doc.scrollHeight - doc.clientHeight;
    const pct = scrollable > 0 ? Math.round((doc.scrollTop / scrollable) * 100) : 0;
    if (pct > maxScroll) maxScroll = pct;

    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function () {
      push({ type: 'scroll', scrollPct: maxScroll });
    }, 500);
  });

  // ---- form field interaction (field name only, never values) ----
  document.addEventListener('focusin', function (e) {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
      push({ type: 'form_focus', target: e.target.name || e.target.id || e.target.tagName });
    }
  });

  // ---- flush on interval + on page hide ----
  setInterval(function () { flush(false); }, FLUSH_INTERVAL);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flush(true);
  });
  window.addEventListener('pagehide', function () { flush(true); });
})();
