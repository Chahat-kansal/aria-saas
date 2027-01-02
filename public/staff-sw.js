// Aria staff app ("My shifts") service worker. Scope: /staff/.
//
// Three jobs, kept apart:
//   1. PUSH      show a notice the server chose to send (the server holds non-urgent ones for the person's morning or
//                next work day; this worker shows whatever arrives, when it arrives).
//   2. OPEN      let the app open and show the last loaded page with no signal. Pages and their code are kept as they
//                are loaded; the freshest copy always wins when there is a connection.
//   3. CLOCK     a clock-in, break or clock-out made with no signal is kept on this device (IndexedDB "aria-staff",
//                store "clock") and sent when the connection is back, even if the app has been closed (Background Sync,
//                where the browser has it). The app itself also sends the queue when it is opened. The server ignores a
//                punch it has already recorded, so sending twice is safe.
//
// Nothing is ever answered from a cache for a POST, PATCH, PUT or DELETE: a write reaches the server or stays queued.

const VERSION = 'staff-v1';
const PAGES = VERSION + '-pages';
const CODE = VERSION + '-code';
const DATA = VERSION + '-data';
const KEEP_DATA = ['/api/staff/portal/home', '/api/staff/portal/schedule', '/api/staff/portal/kiosk'];
// The signed-in person's own answers. The server says whose each one is (X-Aria-For). They go when it says this login may not have them any more,
// and when somebody else signs in on this phone. The app also empties everything on signing out (clearKept in StillIn.tsx).
const OWN_DATA = ['/api/staff/portal/home', '/api/staff/portal/schedule'];
async function dropOwn(cache, unlessFor) {
  for (const req of await cache.keys()) {
    if (!OWN_DATA.includes(new URL(req.url).pathname)) continue;
    const kept = await cache.match(req);
    if (unlessFor && kept && kept.headers.get('X-Aria-For') === unlessFor) continue;
    await cache.delete(req);
  }
}
// The time is written on the copy as it is kept, so the page can say "Saved at".
async function keep(cache, key, res) {
  const headers = new Headers(res.headers);
  headers.set('X-Aria-Saved-At', new Date().toISOString());
  await cache.put(key, new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers }));
}

const isFirstAnswer = (html) => html.includes('data-first-answer');
// What a fresh answer does to the kept copies. The answer itself is not used up: it still goes to the page.
async function settle(cacheName, cache, key, path, res) {
  // The very first Home page has one person's shifts in it. It is never kept: the plain page is, and the answers are kept apart, by whose they are.
  if (cacheName === PAGES) {
    if (!res || !res.ok) return undefined;
    const copy = res.clone();
    return isFirstAnswer(await res.clone().text()) ? undefined : keep(cache, key, copy);
  }
  if (cacheName === DATA && OWN_DATA.includes(path)) {
    if (res.status === 401) return dropOwn(cache);
    if (!res.ok) return undefined;
    const copy = res.clone();
    await dropOwn(cache, res.headers.get('X-Aria-For'));
    return keep(cache, key, copy);
  }
  return res && res.ok ? keep(cache, key, res.clone()) : undefined;
}

// ── MADE READY ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// One ordinary open of any staff page is enough for Home and Shifts to open later with no signal. The app asks for this when it opens
// (StaffShell.tsx): on a first visit the pages were loaded before this worker was in charge, and somebody who only opens Home never loads Shifts.
const READY_DATA = ['/api/staff/portal/home', '/api/staff/portal/schedule?view=roster'];
const READY_PAGES = ['/staff/portal', '/staff/portal/schedule'];
const FRESH_MS = 10 * 60 * 1000;
const isFresh = (r) => !!r && Date.now() - Date.parse(r.headers.get('X-Aria-Saved-At') || '') < FRESH_MS;
async function makeReady() {
  const data = await caches.open(DATA);
  for (const p of READY_DATA) {
    if (isFresh(await data.match(p))) continue;
    const res = await fetch(new Request(new URL(p, self.location.origin), { credentials: 'include' }));
    await settle(DATA, data, p, new URL(p, self.location.origin).pathname, res);
    if (res.status === 401) return; // nobody is signed in: nothing more to get ready
  }
  const pages = await caches.open(PAGES), code = await caches.open(CODE);
  for (const p of READY_PAGES) {
    if (isFresh(await pages.match(p))) continue;
    const res = await fetch(new Request(new URL(p, self.location.origin), { credentials: 'include', headers: { Accept: 'text/html' } }));
    if (!res.ok || res.redirected) continue;
    const html = await res.clone().text();
    if (isFirstAnswer(html)) continue;
    // The page's own code and looks first, so a kept page never opens without them.
    const parts = new Set([...html.matchAll(/static\/(?:chunks|css)\/[^"'\\\s)?<>]+\.(?:js|css)/g)].map((m) => '/_next/' + m[0]));
    await Promise.all([...parts].map(async (u) => {
      if (await code.match(u)) return;
      const c = await fetch(u);
      if (!c.ok) throw new Error('not kept: ' + u);
      await code.put(u, c);
    }));
    await keep(pages, p, res);
  }
}
// The words of the language this phone is set to. Kept under their own address, which changes when the words do; the page that was just kept says which one it needs.
const WORDS = '/staff-words/';
async function keepWords(lang) {
  if (!/^[a-z]{2}$/.test(lang || '') || lang === 'en') return;
  const page = await (await caches.open(PAGES)).match(READY_PAGES[0]);
  const at = page && ((await page.text()).match(new RegExp(WORDS + lang + '\\.json\\?v=[0-9a-f]+')) || [])[0];
  if (!at) return;
  const code = await caches.open(CODE);
  if (!(await code.match(at))) { const res = await fetch(at); if (!res.ok) return; await code.put(at, res); }
  // One language, once: older words and other languages make way only when these are here.
  for (const req of await code.keys()) { const u = new URL(req.url); if (u.pathname.startsWith(WORDS) && u.pathname + u.search !== at) await code.delete(req); }
}
// With no signal, the same language from before an update is better than none: a sentence it lacks is in English.
async function words(req) {
  const code = await caches.open(CODE), kept = await code.match(req);
  if (kept) return kept;
  let res;
  try { res = await fetch(req); } catch (err) {
    const path = new URL(req.url).pathname;
    for (const k of await code.keys()) if (new URL(k.url).pathname === path) return code.match(k);
    throw err;
  }
  if (res.ok) code.put(req, res.clone()).catch(() => undefined);
  return res;
}
let gettingReady = null;
self.addEventListener('message', (event) => {
  if (!event.data || event.data.type !== 'staff-ready') return;
  gettingReady = gettingReady || makeReady().catch(() => undefined).finally(() => { gettingReady = null; });
  event.waitUntil(gettingReady.then(() => keepWords(event.data.lang)).catch(() => undefined));
});

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('staff-') && !n.startsWith(VERSION)).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

// ── 1. PUSH ────────────────────────────────────────────────────────────────────────────────────────────────────────────
self.addEventListener('push', (event) => {
  let p = {};
  try { p = event.data ? event.data.json() : {}; } catch (_) { p = { title: 'My shifts', body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(p.title || 'My shifts', {
    body: p.body || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: p.tag || 'staff-notice', renotify: false,
    data: { url: p.url || '/staff/portal/messages' },
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/staff/portal/messages';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
    for (const c of wins) if ('focus' in c && c.url.includes('/staff/')) { c.navigate(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});

// ── 2. OPEN WITH NO SIGNAL ─────────────────────────────────────────────────────────────────────────────────────────────
async function freshFirst(request, cacheName, key) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    settle(cacheName, cache, key || request, new URL(request.url).pathname, res).catch(() => undefined);
    return res;
  } catch (err) {
    const kept = await cache.match(key || request);
    if (!kept) throw err;
    // Marked, so the app can say "showing what loaded last".
    const headers = new Headers(kept.headers);
    headers.set('X-Aria-Kept', '1');
    return new Response(kept.body, { status: kept.status, statusText: kept.statusText, headers });
  }
}
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Built code is named by its contents, so a kept copy is always the right one.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(caches.open(CODE).then(async (cache) => {
      const kept = await cache.match(req);
      if (kept) return kept;
      const res = await fetch(req);
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    }));
    return;
  }
  if (url.pathname.startsWith(WORDS)) { event.respondWith(words(req)); return; }
  if (KEEP_DATA.some((p) => url.pathname === p)) { event.respondWith(freshFirst(req, DATA, url.pathname + url.search)); return; }
  if (!url.pathname.startsWith('/staff/')) return;
  if (req.mode === 'navigate') { event.respondWith(freshFirst(req, PAGES, url.pathname)); return; }
  // The framework's page data: kept per page, apart from the page itself.
  if (req.headers.get('RSC') === '1') event.respondWith(freshFirst(req, PAGES, 'rsc:' + url.pathname));
});

// ── 3. THE CLOCK QUEUE ─────────────────────────────────────────────────────────────────────────────────────────────────
// The same database and store the app uses (src/lib/staff/offline-clock.ts). Keep the two in step.
function db() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('aria-staff', 1);
    open.onupgradeneeded = () => { if (!open.result.objectStoreNames.contains('clock')) open.result.createObjectStore('clock', { keyPath: 'id' }); };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}
function all(d) {
  return new Promise((resolve, reject) => { const r = d.transaction('clock', 'readonly').objectStore('clock').getAll(); r.onsuccess = () => resolve(r.result || []); r.onerror = () => reject(r.error); });
}
function put(d, item) {
  return new Promise((resolve, reject) => { const t = d.transaction('clock', 'readwrite'); t.objectStore('clock').put(item); t.oncomplete = () => resolve(); t.onerror = () => reject(t.error); });
}
const CLOCK_VERSION = 1;
async function sendQueue() {
  const d = await db();
  const items = (await all(d)).filter((i) => !i.done).sort((a, b) => String(a.device_at).localeCompare(String(b.device_at)));
  for (const item of items) {
    // Kept by a newer version than this worker knows: left where it is, and nothing after it goes before it. Same number as QUEUE_VERSION.clock.
    if (item.v != null && !(item.v <= CLOCK_VERSION)) return;
    let res;
    try {
      res = await fetch(item.url, { method: 'POST', credentials: 'include', headers: Object.assign({ 'Content-Type': 'application/json' }, item.headers || {}), body: JSON.stringify(item.body) });
    } catch (_) { throw new Error('still offline'); } // Background Sync tries again later.
    if (res.status >= 500) throw new Error('server not ready');
    // Signed out: leave it queued for when the app is next opened and signed in.
    if (res.status === 401) return;
    let answer = {};
    try { answer = await res.json(); } catch (_) { /* no body */ }
    // Kept, marked done, with what the server said, so the app can tell the person. In order: a later punch is never sent before an earlier one is settled.
    await put(d, Object.assign({}, item, { done: true, ok: res.ok, said: res.ok ? '' : (answer.error || 'This was not accepted.'), settled_at: new Date().toISOString() }));
  }
  const wins = await self.clients.matchAll({ type: 'window' });
  for (const c of wins) c.postMessage({ type: 'staff-clock-sent' });
}
self.addEventListener('sync', (event) => { if (event.tag === 'staff-clock') event.waitUntil(sendQueue()); });
