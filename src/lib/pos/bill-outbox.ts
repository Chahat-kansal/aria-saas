/**
 * POS-2 — an order for a table is kept on this device until the server has it.
 *
 * It is written before it is sent and leaves only when the server says yes. Lost connection, a closed tab, a
 * dead battery: it is still here and goes out again, in the order it was taken. The server knows every line
 * by its id, so sending it twice adds it once. Same idea as unsaved-sales.ts; kept apart because these are
 * not sales and must never be read as one.
 */
import type { SentLine } from '@/lib/pos/bill-cart'
import { isNewer, NEWER_SAID, QUEUE_VERSION } from '@/lib/offline-version'

export const OUTBOX_PREFIX = 'aria_pos_bill_order:'
export const SEND_TIMEOUT_MS = 20_000
export interface BillOrder {
  op: 'add'; bill_id: string; send_id: string; table_id: string | null; more_table_ids?: string[]; name: string | null; covers?: number | null
  served_by: string | null; outlet_id: string | null; customer_id: string | null; note?: string | null; lines: SentLine[]
}
export interface WaitingOrder { ref: string; at: number; business_id: string; label: string; order: BillOrder; state: 'sending' | 'waiting' | 'refused'; tries: number; last_try: number; reason: string | null; /** The order as it was on screen, to put back. */ cart: unknown[]; /** M78 */ v?: number }
export interface OrderAnswer { bill_id: string; sent: number; on_new_bill?: boolean; tables_taken?: string[] }

export function createBillOutbox(deps: { send: (body: string) => Promise<Response>; onSaved: (o: WaitingOrder, a: OrderAnswer) => void }) {
  const memory = new Map<string, WaitingOrder>()
  const listeners = new Set<() => void>()
  let busy = false, again = false, timer: ReturnType<typeof setInterval> | null = null, started = false, biz: string | null = null
  let cached: WaitingOrder[] = []
  const store = (): Storage | null => { try { return typeof window === 'undefined' ? null : window.localStorage } catch { return null } }

  function all(): WaitingOrder[] {
    const out = new Map<string, WaitingOrder>(), st = store()
    try {
      for (let i = 0; st && i < st.length; i++) {
        const k = st.key(i); if (!k?.startsWith(OUTBOX_PREFIX)) continue
        try { const o = JSON.parse(st.getItem(k) ?? '') as WaitingOrder; if (o?.ref && o.order) out.set(o.ref, isNewer('bill_order', o) ? { ...o, state: 'waiting', tries: Math.max(1, Number(o.tries) || 0), reason: NEWER_SAID } : o) } catch { console.error('[bill-outbox] unreadable order left in place:', k) }
      }
    } catch { /* memory still answers */ }
    memory.forEach((o, ref) => out.set(ref, o))
    return [...out.values()].sort((a, b) => a.at - b.at)
  }
  function changed() {
    cached = all(); listeners.forEach(l => l())
    if (started && cached.length > 0 && !timer) timer = setInterval(() => void pump(false), 5_000)
    if (cached.length === 0 && timer) { clearInterval(timer); timer = null }
  }
  function write(o: WaitingOrder) {
    try { const st = store(); if (!st) throw new Error('no storage'); st.setItem(OUTBOX_PREFIX + o.ref, JSON.stringify(o)); memory.delete(o.ref) } catch { memory.set(o.ref, o) }
    changed()
  }
  function drop(ref: string) { memory.delete(ref); try { store()?.removeItem(OUTBOX_PREFIX + ref) } catch { /* the server ignores a repeat */ } changed() }

  async function pump(now: boolean) {
    if (busy) { again = true; return }
    if (!started) return
    busy = true
    try {
      for (const o of all()) {
        if (o.business_id !== biz || isNewer('bill_order', o)) continue
        if (o.state === 'refused' && !now) continue
        if (!now && o.tries > 0 && Date.now() - o.last_try < Math.min(60_000, 5_000 * o.tries)) break // keep the order they were taken in
        const tried = { ...o, state: 'sending' as const, tries: o.tries + 1, last_try: Date.now() }
        write(tried)
        let r: Response | null = null
        try { r = await Promise.race([deps.send(JSON.stringify(o.order)), new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), SEND_TIMEOUT_MS))]) } catch { /* no connection */ }
        const d = r ? await r.json().catch(() => null) as { error?: string; bill_id?: string; sent?: number; on_new_bill?: boolean; tables_taken?: string[] } | null : null
        if (r?.ok && d?.bill_id) { drop(o.ref); deps.onSaved(o, { bill_id: d.bill_id, sent: d.sent ?? 0, on_new_bill: d.on_new_bill, tables_taken: d.tables_taken }); continue }
        const no = !!r && r.status >= 400 && r.status < 500 && ![401, 408, 425, 429].includes(r.status)
        write({ ...tried, state: no ? 'refused' : 'waiting', reason: no ? d?.error ?? `The server refused it (${r!.status}).` : r?.status === 401 ? 'This till is signed out. Sign in again and it will be sent.' : r ? 'The server had a problem.' : 'No connection.' })
        if (!no) break
      }
    } finally { busy = false }
    if (again) { again = false; void pump(false) } // taken while the last one was on its way
  }
  const online = () => void pump(true)
  const other = (e: StorageEvent) => { if (!e.key || e.key.startsWith(OUTBOX_PREFIX)) changed() }
  return {
    /** Kept first, then sent, in the same tick. */
    add(o: Pick<WaitingOrder, 'business_id' | 'label' | 'order' | 'cart'>) {
      write({ ...o, v: QUEUE_VERSION.bill_order, ref: o.order.send_id, at: Date.now(), state: 'waiting', tries: 0, last_try: 0, reason: null }); void pump(false)
    },
    retry: () => pump(true),
    /** Staff take a refused order back into the till. */
    takeBack(ref: string): WaitingOrder | null { const o = all().find(x => x.ref === ref) ?? null; if (o?.state === 'refused') { drop(ref); return o } return null },
    setBusiness(b: string | null) { biz = b; if (b) void pump(false) },
    start() { if (started) return; started = true; window.addEventListener('online', online); window.addEventListener('storage', other); changed(); void pump(false) },
    stop() { started = false; window.removeEventListener('online', online); window.removeEventListener('storage', other); if (timer) clearInterval(timer); timer = null },
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
    waiting: () => cached,
  }
}
export type BillOutbox = ReturnType<typeof createBillOutbox>
