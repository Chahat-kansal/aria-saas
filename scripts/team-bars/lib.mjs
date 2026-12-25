// TEAM-7 — what every bar check and the big-shop pictures share: the pretend database, a signed-in browser, and honest measuring.
// The harness must be running with the big shop:  SHOP=big bash scripts/phone-pass/start.sh
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'

export const SIZES = { laptop: { width: 1366, height: 768 }, phone: { width: 384, height: 832 } }
const H = { apikey: 'stub', authorization: 'Bearer stub', 'content-type': 'application/json', prefer: 'return=representation,resolution=merge-duplicates' }

export function database(FAKE) {
  const ask = async (path, init) => { const r = await fetch(FAKE + path, init); if (!r.ok) throw new Error(`pretend database refused ${path}: ${(await r.text()).slice(0, 200)}`); return r.status === 204 ? null : r.json() }
  return {
    reset: () => ask('/__reset', { method: 'POST', body: '{}' }),
    shop: () => ask('/__shop'),
    session: () => ask('/__session'),
    /** Every row, in pages: the pretend database hands back 1,000 at a time, like the real one. */
    rows: async (table, q = '') => { const out = []; for (let off = 0; ; off += 1000) { const page = await ask(`/rest/v1/${table}?select=*${q}&offset=${off}&limit=1000`, { headers: H }); out.push(...page); if (page.length < 1000) return out } },
    patch: (table, q, body) => ask(`/rest/v1/${table}?${q}`, { method: 'PATCH', headers: H, body: JSON.stringify(body) }),
    put: (table, body, conflict = '') => ask(`/rest/v1/${table}${conflict ? '?on_conflict=' + conflict : ''}`, { method: 'POST', headers: H, body: JSON.stringify(body) }),
  }
}

/** A browser signed in as the owner, the way the phone-pass flows do it. Only the app and the pretend database can be reached. */
export async function browser(BASE, FAKE, size, session) {
  const phone = size === 'phone'
  const b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
  const c = await b.newContext({ viewport: SIZES[size], deviceScaleFactor: 1, ...(phone ? { hasTouch: true, isMobile: true } : {}), timezoneId: 'Australia/Melbourne', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP: true, permissions: ['geolocation'], geolocation: { latitude: -37.8136, longitude: 144.9631, accuracy: 10 } })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'), url: BASE }])
  await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
  const p = await c.newPage(); p.setDefaultTimeout(60000)
  await p.addLocatorHandler(p.getByRole('button', { name: 'Dismiss for today' }), async x => { await x.click() })
  return { b, c, p, go: path => p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 }), close: () => b.close().catch(() => {}) }
}

/** People rows on the roster that are wholly in sight: inside the window, inside the scrolling box, and not under anything pinned over it. */
export const rowsInSight = p => p.evaluate(() => {
  const rows = [...document.querySelectorAll('[data-person]')], box = document.querySelector('[data-line-box]')?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight, left: 0 }
  const top = Math.max(0, box.top), bottom = Math.min(innerHeight, box.bottom)
  const seen = rows.filter(r => {
    const q = r.getBoundingClientRect(); if (q.height < 4 || q.top < top - .5 || q.bottom > bottom + .5) return false
    const x = Math.max(q.left, box.left) + 24, hit = y => { const e = document.elementFromPoint(x, y); return !!e && r.contains(e) }
    return hit(q.top + 3) && hit(q.bottom - 3)
  })
  return { total: rows.length, in_sight: seen.length, ids: seen.map(r => r.getAttribute('data-person')), row_height: rows[0] ? Math.round(rows[0].getBoundingClientRect().height) : null, box_top: Math.round(top), box_bottom: Math.round(bottom) }
})

export const ms = n => (n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(1)} s`)
