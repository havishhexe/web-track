(function () {
  const SITE_ID = document.currentScript.getAttribute('data-site-id') || 'default';
  let active = false;
  let overlay = null;
  let dots = [];

  const btn = document.createElement('button');
  btn.textContent = 'View heatmap';
  Object.assign(btn.style, {
    position: 'fixed', bottom: '20px', right: '20px', zIndex: 99999,
    padding: '8px 16px', fontSize: '13px', fontWeight: 600,
    border: 'none', borderRadius: '8px', cursor: 'pointer',
    background: '#4f46e5', color: '#fff', boxShadow: '0 2px 12px rgba(0,0,0,.15)',
    transition: 'opacity .15s'
  });
  btn.onmouseenter = () => btn.style.opacity = '.85';
  btn.onmouseleave = () => btn.style.opacity = '1';
  document.body.appendChild(btn);

  function toggle() {
    active = !active;
    btn.textContent = active ? 'Hide heatmap' : 'View heatmap';
    btn.style.background = active ? '#dc2626' : '#4f46e5';
    if (active) show(); else hide();
  }

  btn.onclick = toggle;

  function show() {
    overlay = document.createElement('div');
    overlay.id = '_wt_heatmap';
    Object.assign(overlay.style, {
      position: 'fixed', inset: 0, zIndex: 99998,
      pointerEvents: 'none', overflow: 'hidden'
    });
    document.body.appendChild(overlay);

    const path = location.pathname;
    fetch('/api/stats?siteId=' + SITE_ID)
      .then(r => r.json())
      .then(data => {
        dots = (data.clickPoints || []).filter(p => p.path === path);
        render();
      });
  }

  function render() {
    if (!overlay) return;
    overlay.innerHTML = '';
    if (!dots.length) {
      const msg = document.createElement('div');
      msg.textContent = 'No clicks on this page yet';
      Object.assign(msg.style, {
        position: 'absolute', top: '50%', left: '50%',
        transform: 'translate(-50%,-50%)',
        background: 'rgba(0,0,0,.7)', color: '#fff',
        padding: '12px 24px', borderRadius: '8px', fontSize: '14px'
      });
      overlay.appendChild(msg);
      return;
    }
    const docW = document.documentElement.scrollWidth || 1200;
    dots.forEach(p => {
      const dot = document.createElement('div');
      Object.assign(dot.style, {
        position: 'absolute', width: '10px', height: '10px',
        borderRadius: '50%', background: 'rgba(239,68,68,0.5)',
        transform: 'translate(-50%,-50%)',
        left: ((p.x / docW) * 100) + '%',
        top: p.y + 'px'
      });
      const ring = document.createElement('div');
      Object.assign(ring.style, {
        position: 'absolute', top: '50%', left: '50%',
        width: '20px', height: '20px', borderRadius: '50%',
        background: 'rgba(239,68,68,0.15)',
        transform: 'translate(-50%,-50%)'
      });
      dot.appendChild(ring);
      overlay.appendChild(dot);
    });
  }

  function hide() {
    if (overlay) { overlay.remove(); overlay = null; }
  }

  window.addEventListener('scroll', () => { if (active) render(); }, { passive: true });
  window.addEventListener('resize', () => { if (active) render(); }, { passive: true });
})();
