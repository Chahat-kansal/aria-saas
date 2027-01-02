/**
 * M33 — checks with no signal. On this device before anything is sent, gone only when the server says it has it. The id is made here, so sending
 * twice is one check. Another person's checks wait for their own login. Browser only.
 */
import type { Check, Entry, ListVersion } from './record'
import { isNewer, NEWER_SAID, QUEUE_VERSION } from '@/lib/offline-version'

const KEPT = 'aria_food_kept:', LAST = 'aria_food_last', URL_ = '/api/food-record'
export interface Kept { me: string; by: string; check: Check; /** Said no: a person has to look. */ refused?: string; /** M78 — the shape it was kept in. */ v?: number; /** M78 — kept by a newer version: shown with its reason, never sent or taken away here. */ newer?: string }
export interface FoodAnswer { me: { id: string; name: string; owner: boolean }; shop: { name: string; address: string | null }; /** Only with more than one shop, the main one first. */ sites?: Array<{ id: string; name: string }>; home?: string | null; tz: string; today: string; from: string; to: string; versions: ListVersion[]; entries: Entry[] }

export function kept(): Kept[] {
  const out: Kept[] = []
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(KEPT)) try { const r = JSON.parse(localStorage.getItem(k)!) as Kept; out.push(isNewer('food', r) ? { ...r, me: r.me ?? '', by: r.by ?? '', check: { ...r.check, id: k.slice(KEPT.length), made_at: r.check?.made_at ?? '' }, newer: NEWER_SAID } : r) } catch { console.error('[food] unreadable entry left in place:', k) } } } catch { /* nothing kept */ }
  return out.sort((a, b) => a.check.made_at.localeCompare(b.check.made_at))
}
export const forgetCheck = (id: string) => { try { localStorage.removeItem(KEPT + id) } catch { /* not there */ } }
export function keepHere(k: Kept): boolean { try { localStorage.setItem(KEPT + k.check.id, JSON.stringify({ ...k, v: QUEUE_VERSION.food })); return true } catch { return false } }
export const waitingEntries = (me: string): Entry[] => kept().filter(k => k.me === me && !k.refused && !k.newer).map(k => ({ ...k.check, by: k.by, got_at: null, source: 'record' as const }))

async function post(k: Kept, later: boolean): Promise<'ok' | 'wait' | string> {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 10_000)
  try {
    const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ me: k.me, kept: later, check: k.check }), signal: stop.signal })
    if (r.ok && !r.redirected) return 'ok'
    if (r.ok || r.status >= 500 || [401, 408, 409, 429].includes(r.status)) return 'wait'
    return String(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'This was not accepted.')
  } catch { return 'wait' } finally { clearTimeout(t) }
}
/** Written down now. 'kept' = on this device, sent later. Anything else is the reason it was not saved. */
export async function writeCheck(k: Kept): Promise<'ok' | 'kept' | string> {
  const here = keepHere(k), r = await post(k, false)
  if (r === 'ok') { forgetCheck(k.check.id); return 'ok' }
  if (r !== 'wait') { forgetCheck(k.check.id); return r }
  return here ? 'kept' : 'Not saved: there is no connection and this phone cannot keep it. Write it on paper.'
}
let busy: Promise<number> | null = null
export const sendKept = (me: string): Promise<number> => (busy ??= (async () => {
  let n = 0
  for (const k of kept()) {
    if (k.me !== me || k.refused) continue
    if (k.newer) break // in order, like the one below
    const r = await post(k, true)
    if (r === 'wait') break // in order: a cooling check is never there before its start
    if (r === 'ok') { forgetCheck(k.check.id); n++ } else keepHere({ ...k, refused: r })
  }
  return n
})().finally(() => { busy = null }))

/** Today's list as it was last read, for when it cannot be read. */
export async function readToday(): Promise<{ data: FoodAnswer | null; old: boolean; said: string | null }> {
  const last = () => { try { return JSON.parse(localStorage.getItem(LAST) ?? 'null') as FoodAnswer | null } catch { return null } }
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 12_000)
  try {
    const r = await fetch(URL_, { signal: stop.signal })
    if (r.status === 401 || r.status === 403 || r.status === 400) { try { localStorage.removeItem(LAST) } catch { /* not there */ } return { data: null, old: false, said: String(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'You cannot open this.') } }
    if (!r.ok || r.redirected) throw new Error(String(r.status))
    const data = await r.json() as FoodAnswer
    try { localStorage.setItem(LAST, JSON.stringify(data)) } catch { /* it is on screen */ }
    return { data, old: false, said: null }
  } catch { return { data: last(), old: true, said: null } } finally { clearTimeout(t) }
}
