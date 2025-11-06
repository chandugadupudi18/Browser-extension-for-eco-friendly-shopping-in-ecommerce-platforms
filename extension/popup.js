// popup.js
const DATASET_PATH = chrome.runtime.getURL('data/seed_products.json');
const $ = (id) => document.getElementById(id);

function bandClass(band) {
  if (!band) return '';
  const x = String(band).toLowerCase();
  if (x.includes('green')) return 'green';
  if (x.includes('yellow') || x.includes('amber')) return 'yellow';
  return 'red';
}

function normalizeItem(raw) {
  const id = (raw.id || raw.asin || '').toString().toUpperCase() || null;
  const url = raw.url || raw.productUrl || raw.Link || null;

  const price = (raw.price?.amount != null) ? +raw.price.amount
    : (raw.price != null && typeof raw.price !== 'object') ? +raw.price
    : (raw.Price != null) ? +raw.Price
    : null;

  const currency = raw.price?.currency || raw.Currency || '₹';

  return {
    id,
    asin: id,
    url,
    title: raw.title || raw.Title || '',
    domain: raw.domain || raw.Domain || '',
    brand: raw.brand || raw.Brand || '',
    price,
    currency,
    score: raw.score ?? raw.Score ?? null,
    band: raw.categoryBand || raw.band || raw.Band || null,
    image: raw.image || raw.Image || null,
  };
}

async function loadDataset() {
  const res = await fetch(DATASET_PATH, { cache: 'no-store' });
  const json = await res.json();
  if (!Array.isArray(json)) throw new Error('Dataset must be an array of products');
  return json.map(normalizeItem);
}

function extractASINFromUrl(url) {
  const m =
    /\/(?:dp|gp\/product|-)\s*\/(B0[A-Z0-9]{8}|[A-Z0-9]{10})/i.exec(url) ||
    /\/(B0[A-Z0-9]{8}|[A-Z0-9]{10})(?:[/?]|$)/i.exec(url);
  return m?.[1] || null;
}

async function getActiveTabUrl() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.url || '';
}

function priceString(p, c) {
  return (p != null && !isNaN(+p)) ? `${c || ''}${(+p).toFixed(2)}` : '';
}

/* ------------- header coin badge ------------- */
async function renderCoins() {
  try {
    const { coins } = await chrome.runtime.sendMessage({ type: 'GET_COINS' });
    const el = $('headerTitle');
    if (!el) return;
    let balance = $('ecoCoinBalance');
    if (!balance) {
      balance = document.createElement('span');
      balance.id = 'ecoCoinBalance';
      balance.style.cssText = 'float:right;font-weight:800;';
      el.appendChild(balance);
    }
    balance.textContent = `🪙 ${coins}`;
  } catch {}
}

/* ------------- score circle ------------- */
function renderScoreCircle(score, band) {
  const cls = bandClass(band);
  const s = (score != null) ? score : '—';
  return `<div class="score ${cls}">${s}</div>`;
}

function renderCurrentProduct(p) {
  const scoreEl = $('score');
  const headEl  = $('headerTitle');
  const metaEl  = $('meta');

  if (!p) {
    headEl.textContent = 'No matching product';
    scoreEl.innerHTML = `<div class="muted">Open an Amazon product page, or ensure this URL exists in your dataset.</div>`;
    metaEl.textContent = '';
    return;
  }

  headEl.textContent = p.title || 'Product';
  scoreEl.innerHTML = `<div class="scorewrap">${renderScoreCircle(p.score, p.band)}</div>`;
  metaEl.textContent = [p.brand, priceString(p.price, p.currency)].filter(Boolean).join(' • ');
}

function altCardHTML(a) {
  const pstr = priceString(a.price, a.currency);
  const bandCls = bandClass(a.band);
  return `
    <a class="alt" href="${a.url}" target="_blank" rel="noopener"
       data-asin="${a.id || ''}" data-url="${a.url || ''}"
       data-band="${bandCls}" data-price="${a.price ?? ''}">
      ${a.image
        ? `<img class="alt-img" src="${a.image}" alt="">`
        : `<div class="img-ph alt-img" title="Loading image…"></div>`
      }
      <div class="alt-body">
        <div class="alt-title">${a.title || 'Alternative'}</div>
        <div class="alt-meta">
          <span>Score: <b>${a.score ?? '—'}</b></span>
          ${pstr ? `<span class="pill"><span class="price">${pstr}</span></span>` : ''}
          ${a.band ? `<span class="band ${bandCls}">${a.band}</span>` : ''}
        </div>
      </div>
    </a>
  `;
}

async function progressivelyFillAltImages(containerEl) {
  const items = Array.from(containerEl.querySelectorAll('.alt'));
  for (const card of items) {
    const imgHolder = card.querySelector('.alt-img');
    if (imgHolder?.tagName === 'IMG' && imgHolder.getAttribute('src')) continue;

    const asin = card.getAttribute('data-asin') || null;
    const url = card.getAttribute('data-url') || null;
    if (!url) continue;

    const res = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'RESOLVE_IMAGE', asin, url }, resolve);
    });

    const resolved = res?.imageUrl;
    if (resolved) {
      const img = document.createElement('img');
      img.className = 'alt-img';
      img.src = resolved;
      img.alt = '';
      imgHolder.replaceWith(img);
    }
  }
}

function renderAlts(ds, current) {
  const el = $('alts');
  if (!el) return;

  const domain = current.domain;
  const currPrice = (current.price != null && !isNaN(+current.price)) ? +current.price : null;

  const alts = ds
    .filter(p =>
      p.id !== current.id &&
      (domain ? p.domain === domain : true) &&
      (p.score != null && current.score != null ? p.score > current.score : true) &&
      (currPrice != null && p.price != null ? +p.price < currPrice : true)
    )
    .sort((a, b) => {
      const sc = (b.score ?? -Infinity) - (a.score ?? -Infinity);
      if (sc !== 0) return sc;
      const pa = (a.price != null) ? +a.price : Infinity;
      const pb = (b.price != null) ? +b.price : Infinity;
      return pa - pb;
    })
    .slice(0, 6);

  if (!alts.length) {
    el.innerHTML = `<div class="muted">No higher-score, cheaper alternatives in ${domain || 'this category'}.</div>`;
    return;
  }

  el.innerHTML = alts.map(altCardHTML).join('');
  progressivelyFillAltImages(el);
}

/* ------- Simple toast in-popup (for brief feedback before nav) ------- */
function ensureToastRoot() {
  let t = document.getElementById('greenToast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'greenToast';
    t.style.cssText = `
      position: fixed; left: 12px; right: 12px; bottom: 12px;
      background: #065f46; color: #ecfdf5; border: 1px solid #10b981;
      padding: 10px 12px; border-radius: 10px; font-weight: 700;
      box-shadow: 0 10px 24px rgba(0,0,0,.18); display: none; z-index: 9999;
    `;
    document.body.appendChild(t);
  }
  return t;
}
function showToast(msg, ttl = 1200) {
  const t = ensureToastRoot();
  t.textContent = msg;
  t.style.display = 'block';
  setTimeout(() => { t.style.display = 'none'; }, ttl);
}

/* ------- bootstrap ------- */
async function main() {
  const statusEl = $('status');
  try {
    statusEl.textContent = 'Loading…';

    const [ds, url] = await Promise.all([loadDataset(), getActiveTabUrl()]);
    const asin = extractASINFromUrl(url);

    const current =
      ds.find(p => p.id && asin && p.id.toUpperCase() === asin.toUpperCase()) ||
      ds.find(p => p.url && url && p.url.split('?')[0] === url.split('?')[0]) ||
      null;

    // expose current for click handler
    window.__currentProduct = current || null;

    renderCurrentProduct(current);
    await renderCoins();

    if (current) {
      renderAlts(ds, current);
    } else {
      $('alts').innerHTML = `<div class="muted">Couldn’t locate this page in dataset.</div>`;
    }

    statusEl.textContent = '';
  } catch (e) {
    console.error(e);
    statusEl.textContent = 'Error loading dataset';
  }
}

/* ------- ONE global click handler (NO passive) ------- */
(function attachAltClickHandlerOnce() {
  const altsContainer = document.getElementById('alts');
  if (!altsContainer || altsContainer._ecoHandlerBound) return;
  altsContainer._ecoHandlerBound = true;

  altsContainer.addEventListener('click', async (evt) => {
    const a = evt.target.closest('a.alt');
    if (!a) return;

    // Prevent immediate navigation so toast can show
    evt.preventDefault();

    const href = a.getAttribute('href');
    const band = (a.getAttribute('data-band') || '').toLowerCase();
    const altPriceStr = a.getAttribute('data-price');
    const altPrice = altPriceStr ? +altPriceStr : null;

    const curr = window.__currentProduct || {};
    const currPrice = (curr && curr.price != null && !isNaN(+curr.price)) ? +curr.price : null;
    const cheaper = (altPrice != null && currPrice != null) ? (altPrice < currPrice) : false;

    try {
      const res = await chrome.runtime.sendMessage({
        type: 'AWARD_ALT_CLICK',
        band,
        cheaper,
        currentAsin: (curr && (curr.id || curr.asin)) || null,
        altUrl: a.getAttribute('data-url') || href || null
      });

      // brief toast in the popup
      showToast(`Hurrah! +${res?.amount ?? 2} green points added to your wallet`, 1000);
      setTimeout(renderCoins, 300);

      // queue a one-time toast for the destination page
      await chrome.runtime.sendMessage({
        type: 'SET_NEXT_PAGE_TOAST',
        urlPrefix: (a.getAttribute('data-url') || href || '').split('#')[0].split('?')[0],
        amount: res?.amount ?? 2,
        message: `Hurrah! +${res?.amount ?? 2} green points added to your wallet`
      });

    } catch (_) {}

    // open the alternative after a short delay
    setTimeout(() => {
      chrome.tabs.create({ url: href });
      window.close();
    }, 900);
  });
})();

document.addEventListener('DOMContentLoaded', main);
