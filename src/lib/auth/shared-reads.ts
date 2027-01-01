/**
 * CALM-1 (2 Jan 2027) — "who is this?" is asked once in ten seconds, not twenty times at once.
 *
 * Opening a dashboard page made the menu fetch about 20 pages ahead, each asking Supabase who the person is, which shop is open and whether it is
 * paid up. One person made 1,971 calls in 90 seconds, 1,011 of them those three questions, and the small database stood still for 11 seconds
 * (1 Jan 20:47, 2 Jan 01:12). The answer is kept for ten seconds under the sign-in token itself: a new token is a new question, signing out or any
 * change to the account forgets it, and only a good answer is kept. Somebody signed out from another device is out within ten seconds here.
 *
 * Which shop is open is NOT kept for anything that reads or writes a shop's data. Only the middleware keeps it, for its "is the plan paid" gate.
 */
export const KEEP_MS = 10_000
const MOST = 500
interface Kept { at: number; status: number; type: string; body: string }

export function sharedReads(ask: typeof fetch, opts: { gate?: boolean; join?: boolean; now?: () => number; store?: Map<string, Kept>; waiting?: Map<string, Promise<Kept | Response>> } = {}): typeof fetch {
  const { gate = false, join = false, now = Date.now, store = KEPT, waiting = WAITING } = opts
  return async (input, init) => {
    const url = String(typeof input === 'object' && 'url' in input ? input.url : input), method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase()
    const token = new Headers(init?.headers).get('authorization') ?? '', path = url.split('?')[0]
    if (path.includes('/auth/v1/') && method !== 'GET') { const r = await ask(input, init); forget(store, token); return r }
    const same = method === 'GET' && token && (path.endsWith('/auth/v1/user') || (gate && /\/rest\/v1\/(user_active_business|businesses)$/.test(path)))
    if (!same) return ask(input, init)
    const key = token + ' ' + url, old = store.get(key)
    if (old && now() - old.at < KEEP_MS) return again(old)
    const read = async (): Promise<Kept | Response> => {
      const r = await ask(input, init); if (r.status !== 200) return r
      const k = { at: now(), status: 200, type: r.headers.get('content-type') ?? 'application/json', body: await r.text() }
      if (store.size >= MOST) for (const [a, b] of store) if (store.size >= MOST || now() - b.at >= KEEP_MS) store.delete(a)
      store.set(key, k); return k
    }
    // Two requests on one server may wait for one answer. The edge runtime forbids waiting on another request's call, so the middleware does not.
    if (!join) { const k = await read(); return k instanceof Response ? k : again(k) }
    let p = waiting.get(key); const mine = !p
    if (!p) { p = read().finally(() => waiting.delete(key)); waiting.set(key, p) }
    const k = await p.catch(e => { if (mine) throw e; return null })
    if (k && !(k instanceof Response)) return again(k)
    return mine && k ? k : ask(input, init) // the one waited for went wrong: ask for yourself
  }
}
const KEPT = new Map<string, Kept>(), WAITING = new Map<string, Promise<Kept | Response>>()
const again = (k: Kept) => new Response(k.body, { status: k.status, headers: { 'content-type': k.type } })
function forget(store: Map<string, Kept>, token: string) { if (token) for (const k of [...store.keys()]) if (k.startsWith(token + ' ')) store.delete(k) }
