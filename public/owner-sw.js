// Aria Owner App — push notification service worker (OWNER-APP PH-4).
// Mirrors public/community-sw.js's proven structure (that one serves CUSTOMER pushes on
// /community/). Kept as a SEPARATE worker with a tight /owner/ scope rather than extending the
// community one, because the two have different scopes, different audiences, and different
// deep-link targets — a single worker would have to serve both scopes and could not be registered
// under /owner/ without widening the community worker's scope too.

self.addEventListener('install', () => {
  // Take over immediately so the first registration starts handling pushes.
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    payload = { title: 'Aria', body: event.data ? event.data.text() : '' };
  }

  const title = payload.title || 'Aria';
  const options = {
    body: payload.body || '',
    // Real asset paths, verified present (public/icons/) — the community worker's '/icon-192.png'
    // and '/icon-72.png' don't exist at those roots; the app's actual icons live under /icons/,
    // matching src/app/manifest.ts. A missing icon degrades to the browser default rather than
    // failing the notification, but pointing at real files means the buzz looks like Aria.
    icon: payload.icon || '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    // tag collapses same-subject notifications in the tray — belt-and-braces on top of the
    // DB-level unique(subject_type, subject_id, reason) dedupe that is the real attention-law
    // enforcer server-side.
    tag: payload.tag || 'aria-owner',
    renotify: false,
    data: { url: payload.url || '/owner' },
    vibrate: [60, 30, 60],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/owner';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((winList) => {
      // Focus an already-open owner-app tab and navigate it to the exact subject (decision sheet
      // or Jobs tab) rather than opening a duplicate window.
      for (const c of winList) {
        if ('focus' in c && c.url.includes('/owner/')) {
          c.navigate(url);
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});

// ── OWNER-APP PH-5 Part A — OFFLINE READS ─────────────────────────────────────────────────────
// Stale-while-revalidate for the owner app's GET endpoints so Today/Decisions/Jobs render from the
// last sync instead of going blank on a dead network. The app marks the data "as of <last sync>"
// from the timestamp stored alongside each cached response.
//
// SCOPED DELIBERATELY: only owner-app GETs are cached. Nothing is cached for POST/PATCH/DELETE —
// a write must reach the server or be queued client-side (see src/lib/owner-app/offline-queue.ts),
// never silently "succeed" from a worker.
const OWNER_CACHE = 'aria-owner-v1';
const CACHEABLE_GET = [
  '/api/owner/today',
  '/api/owner/decisions',
  '/api/owner/jobs',
];

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;                       // writes are never served from cache
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!CACHEABLE_GET.some(p => url.pathname.startsWith(p))) return;

  event.respondWith((async () => {
    const cache = await caches.open(OWNER_CACHE);
    try {
      const fresh = await fetch(req);
      if (fresh && fresh.ok) {
        // Stamp the sync time INTO the cached copy so the UI can say "as of ..." honestly rather
        // than guessing, and clone before caching (a Response body is single-use).
        const body = await fresh.clone().json().catch(() => null);
        if (body && typeof body === 'object') {
          const stamped = new Response(
            JSON.stringify({ ...body, _cached_at: new Date().toISOString() }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
          await cache.put(req, stamped.clone());
        }
      }
      return fresh;
    } catch {
      // Offline — serve the last good copy. It already carries _cached_at, so the UI can mark it
      // stale. If there is no cached copy the request genuinely fails: better an honest error than
      // a fabricated empty state that looks like "nothing needs you".
      const hit = await cache.match(req);
      if (hit) return hit;
      return new Response(JSON.stringify({ error: 'offline', offline: true }), {
        status: 503, headers: { 'Content-Type': 'application/json' },
      });
    }
  })());
});

// ── PARITY-14+15 P1 — INSTALLABLE OWNER APP: offline shell, static assets, share target ───────────
// ADDED below the PH-4/PH-5 handlers, which are unchanged. A fetch event goes to every listener in
// registration order; the first to call respondWith wins, and PH-5's listener above only answers its
// three API paths — so the listener below only ever sees requests PH-5 left alone.
//
//  1. SHARE TARGET (POST /owner/<slug>/share-in): the files from the phone's share sheet are kept in
//     Cache Storage (they survive a sign-in redirect) and the app opens /owner/<slug>/share, which
//     uploads them with the owner's session. Nothing is sent to a model: Ask opens with them attached.
//  2. OWNER PAGES (navigations under /owner/): network first; offline → the last copy of that page,
//     else the offline shell. Never a fake "nothing needs you".
//  3. /_next/static/ assets: cache first (content-hashed file names — a new deploy has new names).
//  4. /api/owner/tile: same stale-while-offline stamping as PH-5, so the pinned tile opens offline.
const SHELL_CACHE = 'aria-owner-shell-v1';
const SHARE_CACHE = 'aria-owner-share-v1';
const OFFLINE_URL = '/owner-offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.add(OFFLINE_URL)).catch(() => undefined));
});

async function stashShare(request, slug) {
  const form = await request.formData();
  const cache = await caches.open(SHARE_CACHE);
  // One share at a time: a new share replaces anything an earlier one left behind.
  for (const k of await cache.keys()) await cache.delete(k);
  const meta = { title: form.get('title') || '', text: form.get('text') || '', url: form.get('url') || '', files: [] };
  let i = 0;
  for (const f of form.getAll('files')) {
    if (typeof f === 'string' || i >= 5) continue;
    const key = '/__owner_share__/' + i;
    await cache.put(key, new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(f.name || ('shared-' + i)) } }));
    meta.files.push(key);
    i++;
  }
  await cache.put('/__owner_share__/meta', new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }));
  return Response.redirect('/owner/' + slug + '/share', 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const share = req.method === 'POST' && url.pathname.match(/^\/owner\/([^/]+)\/share-in\/?$/);
  if (share) {
    event.respondWith(stashShare(req, share[1]).catch(() => fetch(req)));
    return;
  }
  if (req.method !== 'GET') return;

  if (req.mode === 'navigate' && url.pathname.startsWith('/owner/')) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok && !fresh.redirected) await cache.put(req, fresh.clone());
        return fresh;
      } catch {
        return (await cache.match(req)) || (await cache.match(OFFLINE_URL)) || new Response('Offline', { status: 503 });
      }
    })());
    return;
  }

  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const fresh = await fetch(req);
      if (fresh && fresh.ok) await cache.put(req, fresh.clone());
      return fresh;
    })());
    return;
  }

  if (url.pathname.startsWith('/api/owner/tile')) {
    event.respondWith((async () => {
      const cache = await caches.open(OWNER_CACHE);
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) {
          const body = await fresh.clone().json().catch(() => null);
          if (body && typeof body === 'object') {
            await cache.put(req, new Response(JSON.stringify({ ...body, _cached_at: new Date().toISOString() }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
          }
        }
        return fresh;
      } catch {
        const hit = await cache.match(req);
        if (hit) return hit;
        return new Response(JSON.stringify({ error: 'offline', offline: true }), { status: 503, headers: { 'Content-Type': 'application/json' } });
      }
    })());
  }
});
