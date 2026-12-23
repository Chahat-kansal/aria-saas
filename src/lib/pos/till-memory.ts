/**
 * POS-1 — what the till needs to open with no internet: the last answer to each list it loads at the start.
 *
 * Online nothing changes: every list comes from the server, and the answer is kept. The kept copy is used only
 * when the request gets NO answer, and only for a list this page has not had live yet — so a till that is
 * running keeps what it has on screen, exactly as before.
 *
 * In the Cache API, not localStorage: a big catalogue must never use up the room unsaved sales need.
 */
const CACHE = 'aria-till-lists-v1'
const SAVED_AT = 'x-till-saved-at'
const opened = Date.now()
const live = new Set<string>()
let since: number | null = null
const listeners = new Set<() => void>()

const store = async () => (typeof caches === 'undefined' ? null : caches.open(CACHE).catch(() => null))
const say = (at: number | null) => { if (at !== since) { since = at; listeners.forEach(l => l()) } }

async function keep(key: string, res: Response) {
  try {
    const c = await store(); if (!c) return
    const body = await res.text()
    if (key === '/api/pos/products') await dropOtherShop(c, body)
    await c.put(key, new Response(body, { headers: { 'Content-Type': 'application/json', [SAVED_AT]: String(Date.now()) } }))
  } catch (e) { console.warn('[till-memory] not kept:', key, (e as Error).message) }
}

/** The shop changed since the lists were kept: anything from before this page opened belongs to the other one. */
async function dropOtherShop(c: Cache, body: string) {
  const old = await c.match('/api/pos/products')
  if (!old) return
  const was = (await old.json() as { business_id?: string }).business_id, now = (JSON.parse(body) as { business_id?: string }).business_id
  if (was === now) return
  for (const k of await c.keys()) if (Number((await c.match(k))?.headers.get(SAVED_AT) ?? 0) < opened) await c.delete(k)
}

/** Not `async`, so the request leaves in the same tick as a plain fetch did (terminal-store/actions.ts). */
export function remembered(url: string, key = url): Promise<Response> {
  const note = (res: Response) => {
    if (res.ok && !res.redirected) { live.add(key); if (key === '/api/pos/products') say(null); void keep(key, res.clone()) }
    return res
  }
  const asked = fetch(url)
  // Had it live already: the caller gets fetch's own promise, a failure included. The copy is made on the side.
  if (live.has(key)) { asked.then(note, () => {}); return asked }
  return asked.then(note, async e => {
    const saved = await (await store())?.match(key)
    if (!saved) throw e
    if (key === '/api/pos/products') say(Number(saved.headers.get(SAVED_AT)) || null)
    return saved
  })
}

/** Signing out, or moving to another shop. Unsaved sales are not touched. */
export async function forgetTill() {
  live.clear(); say(null)
  if (typeof caches === 'undefined') return
  await Promise.all([caches.delete(CACHE), caches.delete('aria-till-shell-v1')]).catch(() => {})
}

/** When the list on screen was saved; null = it came from the server. */
export const savedListSince = () => since
export const onSavedList = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
