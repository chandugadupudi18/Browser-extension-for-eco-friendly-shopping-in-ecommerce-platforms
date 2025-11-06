// contentScript.js
(function () {
  const LOG = (...a) => console.log('[eco-content]', ...a);
  const DATA_URL = chrome.runtime.getURL('data/seed_products.json');

  // FIXED: use the mp3 at the extension root (and exposed via WAR in manifest)
  const COIN_SOUND_URL = chrome.runtime.getURL('coin-recieved-230517.mp3./coin');

  // --- URL / ASIN helpers ----------------------------------------------------
  function extractASINFromLocation(loc = location) {
    try {
      const m = loc.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
      return m ? m[1].toUpperCase() : null;
    } catch {
      return null;
    }
  }

  // --- Dataset ---------------------------------------------------------------
  let DATASET = null;
  async function loadDataset() {
    if (DATASET) return DATASET;
    try {
      const res = await fetch(DATA_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = await res.json();
      const arr = Array.isArray(raw) ? raw : [raw];
      DATASET = arr.map(p => ({
        id: (p.asin || p.id || '').toString().toUpperCase(),
        url: p.productUrl || p.url || '',
        title: p.title || '',
        image: p.image || '',
        score: (typeof p.score === 'number') ? p.score : null,
        price: (p.price && typeof p.price.amount === 'number')
          ? p.price.amount
          : (typeof p.price === 'number' ? p.price : null),
        currency: (p.price && p.price.currency) ? p.price.currency : (p.currency || '₹'),
        domain: p.domain || '',
        band: p.categoryBand || null
      }));
      return DATASET;
    } catch (e) {
      LOG('dataset load failed:', e);
      DATASET = [];
      return DATASET;
    }
  }

  // --- UI bits ---------------------------------------------------------------
  function bandIsGreen(band) { return (band || '').toLowerCase().includes('green'); }
  function bandColor(band) {
    const b = (band || '').toLowerCase();
    if (b.includes('green')) return '#16a34a';
    if (b.includes('yellow') || b.includes('amber')) return '#a16207';
    if (b.includes('red')) return '#b91c1c';
    return '#2563eb';
  }

  function injectBadge(prod) {
    document.getElementById('eco_score_badge')?.remove();

    const badge = document.createElement('div');
    badge.id = 'eco_score_badge';
    badge.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;">
        <div style="
          width:42px;height:42px;border-radius:999px;display:flex;align-items:center;justify-content:center;
          background:${bandColor(prod.band)};color:#fff;font-weight:800;font-size:14px;
          box-shadow:inset 0 0 0 4px rgba(255,255,255,.15);
        ">${prod.score ?? '—'}</div>
        <div style="display:flex;flex-direction:column">
          <div style="font:600 12px/1.1 system-ui">Eco-Score</div>
          <div style="font:700 13px/1.2 system-ui">${prod.title?.slice(0,60) || 'This product'}</div>
        </div>
      </div>
    `;
    badge.style.cssText = `
      position: fixed; z-index: 2147483647; right: 12px; bottom: 12px;
      background: #ffffff; color: #111827; border: 1px solid #e5e7eb;
      border-left: 6px solid ${bandColor(prod.band)};
      border-radius: 12px; padding: 10px 12px; max-width: 320px;
      box-shadow: 0 10px 24px rgba(0,0,0,.12);
    `;
    document.documentElement.appendChild(badge);
  }

  function showToast(msg, sub = '') {
    document.getElementById('eco_toast')?.remove();

    const toast = document.createElement('div');
    toast.id = 'eco_toast';
    toast.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px">
        <div style="
          width:30px;height:30px;border-radius:50%;background:#16a34a;color:#fff;
          display:flex;align-items:center;justify-content:center;font-weight:800">✓</div>
        <div style="display:flex;flex-direction:column">
          <div style="font:700 13px/1.2 system-ui">${msg}</div>
          ${sub ? `<div style="font:12px/1.2 system-ui;color:#374151">${sub}</div>` : ''}
        </div>
      </div>
    `;
    toast.style.cssText = `
      position: fixed; right: 12px; bottom: 72px; z-index:2147483647;
      background:#ffffff; color:#111827; border:1px solid #e5e7eb; border-radius:12px;
      padding:10px 12px; box-shadow:0 8px 20px rgba(0,0,0,.12); opacity:0; transform:translateY(8px);
      transition:opacity .18s ease, transform .18s ease;
    `;
    document.documentElement.appendChild(toast);
    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
    });
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      setTimeout(() => toast.remove(), 220);
    }, 2400);
  }

  // bottom-right toast for next-page arrival (sits just above the badge)
  function showFloatingToast(text) {
    const old = document.getElementById('eco_toast_page');
    if (old) old.remove();

    const toast = document.createElement('div');
    toast.id = 'eco_toast_page';
    toast.textContent = text;
    toast.style.cssText = `
      position: fixed; right: 14px; bottom: 94px;
      z-index: 2147483647; background: #16a34a; color: #fff;
      padding: 10px 12px; border-radius: 10px;
      box-shadow: 0 10px 24px rgba(0,0,0,.18);
      font: 13px/1.3 system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      max-width: 260px;
    `;
    document.documentElement.appendChild(toast);
    setTimeout(() => toast.remove(), 2000);
  }

  async function playCoinSound() {
    try {
      const audio = new Audio(COIN_SOUND_URL);
      audio.volume = 0.7;
      await audio.play();
    } catch {
      // fallback if autoplay is blocked: arm one-time click
      const once = () => {
        const a = new Audio(COIN_SOUND_URL);
        a.volume = 0.7;
        a.play().catch(()=>{});
        document.removeEventListener('click', once, true);
      };
      document.addEventListener('click', once, true);
    }
  }

  async function maybeShowNextPageToast() {
    try {
      const url = location.href.split('#')[0];
      const res = await chrome.runtime.sendMessage({ type: 'CONSUME_NEXT_PAGE_TOAST', url });
      if (res?.toast?.message) {
        showFloatingToast(res.toast.message);
        await playCoinSound();
      }
    } catch {}
  }

  // --- Coins bridge ----------------------------------------------------------
  async function awardGreenIfEligible(prod) {
    if (!bandIsGreen(prod.band)) return;

    const { awarded, amount, coins } = await chrome.runtime.sendMessage({
      type: 'AWARD_GREEN_FOR_ASIN',
      asin: prod.id,
      url: prod.url
    }).catch(() => ({ awarded: false }));

    if (awarded) {
      showToast(`Nice choice! +${amount} Green Coins`, `Balance: ${coins}`);
      playCoinSound();
    }
  }

  // --- Main pass -------------------------------------------------------------
  async function evaluatePage() {
    const asin = extractASINFromLocation();
    const ds = await loadDataset();
    if (!asin || !ds.length) return;

    const current =
      ds.find(p => p.id === asin) ||
      ds.find(p => location.href.startsWith(p.url));

    if (!current) return;
    injectBadge(current);
    await maybeShowNextPageToast();   // <— show queued toast (from popup alt click)
    awardGreenIfEligible(current);    // green-view award if applicable
  }

  const start = () => { evaluatePage(); setTimeout(evaluatePage, 1200); };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }

  // SPA-safe URL watcher
  let lastHref = location.href;
  setInterval(() => {
    if (lastHref !== location.href) {
      lastHref = location.href;
      evaluatePage();
    }
  }, 800);
})();
