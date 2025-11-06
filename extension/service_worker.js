// service_worker.js
// -----------------------------------------------------------------------------
// A) Image resolver + tiny cache
// B) Dataset helpers (lookup by URL/ASIN)
// C) Coins logic
// D) One-time next-page toast (session)
// -----------------------------------------------------------------------------

/* ========================= A) IMAGE RESOLVER & CACHE ======================= */
const STORAGE_BUCKET = 'eco_images_v1';

async function getMap() {
  const data = await chrome.storage.local.get(STORAGE_BUCKET);
  return data[STORAGE_BUCKET] || {};
}
async function setMap(map) {
  await chrome.storage.local.set({ [STORAGE_BUCKET]: map });
}

function pickBestImage(urls) {
  const cleaned = Array.from(new Set((urls || []).filter(Boolean)));
  if (!cleaned.length) return null;
  cleaned.sort((a, b) => {
    const ax = (/_(?:SL|SX|SY)(\d+)_/.exec(a)?.[1]) ?? '0';
    const bx = (/_(?:SL|SX|SY)(\d+)_/.exec(b)?.[1]) ?? '0';
    return (+bx) - (+ax);
  });
  return cleaned[0] || null;
}

function extractImageFromHtml(html) {
  const urls = [];
  const og = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["'][^>]*>/i.exec(html);
  if (og?.[1]) urls.push(og[1]);

  const link = /<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["'][^>]*>/i.exec(html);
  if (link?.[1]) urls.push(link[1]);

  const dyn = /data-a-dynamic-image=["'](\{[^"']+\})["']/i.exec(html);
  if (dyn?.[1]) {
    try {
      const decoded = dyn[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      const obj = JSON.parse(decoded);
      urls.push(...Object.keys(obj));
    } catch {}
  }

  const cdnMatches = html.match(/https?:\/\/[^"']+\.(?:jpg|jpeg|png|webp)/gi);
  if (cdnMatches) {
    urls.push(
      ...cdnMatches.filter(u =>
        /images(-na|\.amazon|\.ssl)\.|m\.media-amazon\.com|cloudfront|alicdn|cdn/i.test(u)
      )
    );
  }

  return pickBestImage(urls);
}

async function resolveImageFromWeb(url) {
  try {
    const res = await fetch(url, { credentials: 'omit', cache: 'no-store' });
    const html = await res.text();
    return extractImageFromHtml(html);
  } catch {
    return null;
  }
}

function extractASINFromUrl(url) {
  const m =
    /\/(?:dp|gp\/product|-)\s*\/(B0[A-Z0-9]{8}|[A-Z0-9]{10})/i.exec(url) ||
    /\/(B0[A-Z0-9]{8}|[A-Z0-9]{10})(?:[/?]|$)/i.exec(url);
  return m?.[1] || null;
}

/* ============================ B) DATASET HELPERS =========================== */
const DATA_URL = chrome.runtime.getURL('data/seed_products.json');
let DATASET_PROMISE = null;

async function getDataset() {
  if (!DATASET_PROMISE) {
    DATASET_PROMISE = (async () => {
      const res = await fetch(DATA_URL);
      if (!res.ok) throw new Error(`Dataset fetch failed: ${res.status}`);
      const json = await res.json();
      return Array.isArray(json) ? json : [];
    })();
  }
  return DATASET_PROMISE;
}

async function findProductBy({ url, asin }) {
  const arr = await getDataset();
  if (asin) {
    return arr.find(p => (p.asin || '').toUpperCase() === asin.toUpperCase()) || null;
  }
  if (url) {
    const m = url.match(/\/dp\/([A-Z0-9]{8,12})/i);
    if (m) {
      const hit = arr.find(p => (p.asin || '').toUpperCase() === m[1].toUpperCase());
      if (hit) return hit;
    }
    return arr.find(p => p.productUrl && url.startsWith(p.productUrl)) || null;
  }
  return null;
}

/* =============================== C) COINS ================================== */
const COINS_KEY = 'ecoCoins:v1';
const AWARD_LOG_KEY = 'ecoAwardLog:v1';

const AWARD_VIEW_GREEN   = 2;
const BASELINE_ALT_CLICK = 1;
const GREEN_ALT_CLICK    = 8;
const YELLOW_ALT_CHEAPER = 3;

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

async function getCoins() {
  const { [COINS_KEY]: coins = 0 } = await chrome.storage.local.get(COINS_KEY);
  return Number.isFinite(coins) ? coins : 0;
}
async function setCoins(v) {
  const val = Math.max(0, Math.floor(v || 0));
  await chrome.storage.local.set({ [COINS_KEY]: val });
  return val;
}
async function addCoins(amount) {
  const cur = await getCoins();
  return setCoins(cur + Math.floor(amount || 0));
}
async function getAwardLog() {
  const { [AWARD_LOG_KEY]: log = {} } = await chrome.storage.local.get(AWARD_LOG_KEY);
  return log;
}
async function markAwarded(key) {
  const log = await getAwardLog();
  log[key] = true;
  await chrome.storage.local.set({ [AWARD_LOG_KEY]: log });
}
async function wasAwarded(key) {
  const log = await getAwardLog();
  return !!log[key];
}

chrome.runtime.onInstalled.addListener(() => {
  getCoins().then(()=>{}).catch(()=>{});
});

/* ====================== D) ONE-TIME NEXT-PAGE TOAST ======================== */
const SESSION_TOAST_KEY = 'eco:nextPageToastMap';

async function getToastMap() {
  const got = await chrome.storage.session.get(SESSION_TOAST_KEY);
  return got[SESSION_TOAST_KEY] || {};
}
async function setToastMap(map) {
  await chrome.storage.session.set({ [SESSION_TOAST_KEY]: map });
}

/* =============================== MESSAGING ================================= */
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {

    // --- A) Image cache API ---
    if (msg?.type === 'STORE_IMAGE') {
      const { asin, imageUrl, url } = msg;
      if (!asin && !url) { sendResponse({ ok: false, reason: 'no key' }); return; }
      const key = asin || url;
      const map = await getMap();
      map[key] = { imageUrl, url: url || map[key]?.url || null, ts: Date.now() };
      await setMap(map);
      sendResponse({ ok: true });
      return;
    }

    if (msg?.type === 'GET_IMAGE') {
      const { asin, url } = msg;
      const map = await getMap();
      const key = asin || url;
      sendResponse(map[key] || null);
      return;
    }

    if (msg?.type === 'RESOLVE_IMAGE') {
      let { asin, url } = msg;
      let key = asin || url;
      if (!asin && url) {
        asin = extractASINFromUrl(url);
        key = asin || url;
      }
      const map = await getMap();
      if (key && map[key]?.imageUrl) {
        sendResponse({ imageUrl: map[key].imageUrl, cached: true, key });
        return;
      }
      const imageUrl = url ? await resolveImageFromWeb(url) : null;
      if (key && imageUrl) {
        const map2 = await getMap();
        map2[key] = { imageUrl, url: url || map2[key]?.url || null, ts: Date.now() };
        await setMap(map2);
      }
      sendResponse({ imageUrl, cached: false, key });
      return;
    }

    // --- B) Dataset lookup ---
    if (msg?.type === 'LOOKUP_PRODUCT_FOR_URL') {
      const prod = await findProductBy({ url: msg.url });
      sendResponse({ product: prod || null });
      return;
    }

    // --- C) Coins API ---
    if (msg?.type === 'GET_COINS') {
      sendResponse({ coins: await getCoins() });
      return;
    }

    if (msg?.type === 'AWARD_GREEN_FOR_ASIN') {
      const asin = msg.asin || (await findProductBy({ url: msg.url }))?.asin;
      const id = asin || msg.url || 'unknown';
      const key = `${todayStr()}:VIEW:${id}`;
      if (await wasAwarded(key)) {
        sendResponse({ awarded: false, coins: await getCoins() });
        return;
      }
      await markAwarded(key);
      const coins = await addCoins(AWARD_VIEW_GREEN);
      sendResponse({ awarded: true, amount: AWARD_VIEW_GREEN, coins });
      return;
    }

    if (msg?.type === 'AWARD_ALT_CLICK') {
      const band = (msg.band || '').toLowerCase();
      const cheaper = !!msg.cheaper;
      // accept both 'asin' and 'currentAsin'
      const asin = msg.asin || msg.currentAsin || null;
      const id = asin || msg.altUrl || 'unknown';
      const key = `${todayStr()}:ALT:${id}`;

      if (await wasAwarded(key)) {
        sendResponse({ awarded: false, coins: await getCoins() });
        return;
      }

      let delta = BASELINE_ALT_CLICK;
      if (band === 'green') delta = GREEN_ALT_CLICK;
      else if (band === 'yellow' && cheaper) delta = YELLOW_ALT_CHEAPER;

      await markAwarded(key);
      const coins = await addCoins(delta);
      sendResponse({ awarded: true, amount: delta, coins });
      return;
    }

    // --- D) One-time next-page toast ---
    if (msg?.type === 'SET_NEXT_PAGE_TOAST') {
      const { urlPrefix, amount = 2, message = '' } = msg;
      const map = await getToastMap();
      map[urlPrefix] = { amount, message, ts: Date.now() };
      await setToastMap(map);
      sendResponse({ ok: true });
      return;
    }

    if (msg?.type === 'CONSUME_NEXT_PAGE_TOAST') {
      const { url } = msg;
      const map = await getToastMap();
      const key = Object.keys(map).find(k => url.startsWith(k));
      if (!key) { sendResponse({ toast: null }); return; }
      const toast = map[key];
      delete map[key];
      await setToastMap(map);
      sendResponse({ toast });
      return;
    }

  })();

  return true;
});
