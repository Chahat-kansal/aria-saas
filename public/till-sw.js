// POS-1 — opens the till when there is no internet. Scope: /pos/terminal, which takes in /pos/terminal-next.
// MS-TILL — the till in its other designs (Docket, Counter, Tiles) is a page of its own. It was never kept, so it did not open with no signal.
//
// The page is ALWAYS asked from the network first, so a new version is never hidden by an old copy (that is
// what took the whole site down once). The saved copy is used only when the network gives no answer.
// Nothing under /api/ is touched here: sales go through lib/pos/unsaved-sales.ts, lists through till-memory.ts.
const CACHE = 'aria-till-shell-v1'
const PAGES = ['/pos/terminal', '/pos/terminal-next']
const PAGE_WAIT_MS = 6000
const KEEP_MS = 30 * 24 * 3600 * 1000

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))

// A signed-out till is sent to the login page. That answer is not the till, and the saved till must go.
async function keepPage(res, PAGE) {
  const c = await caches.open(CACHE)
  if (res.redirected || res.type === 'opaqueredirect') { await c.delete(PAGE); return }
  if (res.ok) await c.put(PAGE, res)
}

async function page(req, PAGE) {
  const c = await caches.open(CACHE)
  const saved = await c.match(PAGE)
  const live = fetch(req).then(async res => { await keepPage(res.clone(), PAGE).catch(() => {}); return res })
  if (!saved) return live
  let t
  const slow = new Promise(ok => { t = setTimeout(() => ok(saved.clone()), PAGE_WAIT_MS) })
  return Promise.race([live.catch(() => saved.clone()), slow]).finally(() => clearTimeout(t))
}

// CANOPY-FRAME-1 — inside one of Aria's own windows (Canopy) the browser shows a page only if its answer allows that. The server says so to the
// browser, but not to a page this helper fetched or saved. SAMEORIGIN still keeps every other site out.
function forWindow(req, res) {
  if (req.destination !== 'iframe' || !res || res.type === 'opaqueredirect' || res.redirected || !res.headers.has('X-Frame-Options')) return res
  const headers = new Headers(res.headers)
  headers.set('X-Frame-Options', 'SAMEORIGIN')
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

async function asset(req) {
  const c = await caches.open(CACHE)
  try {
    const res = await fetch(req)
    if (res.ok) { c.put(req, res.clone()).catch(() => {}); return res }
    // After a new release the old page's code is gone from the server (404). The saved copy keeps that page working.
    return (await c.match(req)) || res
  } catch (e) {
    const saved = await c.match(req)
    if (saved) return saved
    throw e
  }
}

self.addEventListener('fetch', e => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (req.mode === 'navigate' && PAGES.includes(url.pathname)) e.respondWith(page(req, url.pathname).then(res => forWindow(req, res)))
  else if (url.pathname.startsWith('/_next/static/')) e.respondWith(asset(req))
})

// The till tells us what it loaded before this worker was in charge.
self.addEventListener('message', e => {
  if (!e.data || e.data.type !== 'keep-till') return
  e.waitUntil((async () => {
    const c = await caches.open(CACHE)
    const PAGE = PAGES.includes(e.data.page) ? e.data.page : PAGES[0]
    const urls = (e.data.urls || []).filter(u => typeof u === 'string' && u.startsWith('/_next/static/'))
    let missing = 0
    for (const u of urls) {
      if (await c.match(u)) continue
      try { const r = await fetch(u); if (r.ok) await c.put(u, r); else missing++ } catch { missing++ }
    }
    // The page goes in last: a saved page whose code is missing would open blank.
    if (missing === 0) { try { await keepPage(await fetch(PAGE, { credentials: 'same-origin' }), PAGE) } catch { /* next time */ } }
    const now = Date.now()
    for (const k of await c.keys()) {
      const p = new URL(k.url).pathname
      if (PAGES.includes(p) || urls.includes(p)) continue
      const at = Date.parse((await c.match(k))?.headers.get('date') || '')
      if (at && now - at > KEEP_MS) await c.delete(k)
    }
  })())
})
