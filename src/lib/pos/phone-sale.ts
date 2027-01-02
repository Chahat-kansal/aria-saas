/**
 * TILL-STALL (3 Jan 2027) — the phone till and a slow server.
 *
 * It sent a sale and waited for the answer with no limit, holding the sale only in memory: on a slow night the cashier stood at "processing" for a
 * minute, and a phone that died in that minute took the sale with it. Now the sale is on the phone before it is sent, and nobody waits longer than
 * WAIT_MS. Sent twice, it is still one sale: the key goes with it and the database refuses the second (idx_pos_sales_biz_idempotency_key).
 */
import { dropQueued, queueSaleV2, readQueue, type QueuedSale, type QueuedSaleBody } from '@/lib/pos-offline'

export const WAIT_MS = 8_000
/** How long until what is kept is tried again when there was no answer. Those tries are not counted. */
export const RETRY_MS = 30_000
/** When the server said no. Such a sale has five tries in all, so they are spread over more than an hour (5, 10, 20, 40 minutes): one bad stretch must not use them up. */
const REFUSED_MS = 5 * 60_000

const onItsWay = new Set<string>(), notBefore = new Map<string, number>()
/** What a retry may send: not a sale whose first try is still out. */
export const readyToSend = (queue: QueuedSale[]): QueuedSale[] => queue.filter(s => !onItsWay.has(s.ref))
/** What goes by itself now. "Sync now" sends the rest too. */
export const dueNow = (queue: QueuedSale[], now = Date.now()): QueuedSale[] => readyToSend(queue).filter(s => (notBefore.get(s.ref) ?? 0) <= now)
export function wasRefused(queue: QueuedSale[], refs: string[], now = Date.now()): void {
  for (const s of queue) if (refs.includes(s.ref)) notBefore.set(s.ref, now + REFUSED_MS * 2 ** Math.max(0, s.attempts - 1))
}

export async function sellFromPhone(o: {
  ref: string; body: QueuedSaleBody; send: () => Promise<Response>
  /** False when the shop is not known yet, so the sale carries no key and a second copy would not be recognised: then it waits, as it always did. */
  keyed: boolean
  /** The answer came after the cashier had moved on, and it was yes. */
  savedLate?: () => void
  waitMs?: number
}): Promise<'saved' | 'kept'> {
  const sent = () => o.send().then(r => r.ok, () => false)
  if (o.keyed) queueSaleV2(o.ref, o.body)
  // Storage full or switched off: the phone is not holding it, so nobody may be told that it is.
  if (!o.keyed || !readQueue().some(s => s.ref === o.ref)) {
    if (await sent()) return 'saved'
    queueSaleV2(o.ref, o.body); return 'kept'
  }
  onItsWay.add(o.ref)
  let gone = false, timer: ReturnType<typeof setTimeout> | undefined
  const answer = sent().then(ok => { onItsWay.delete(o.ref); if (ok) { dropQueued(o.ref); if (gone) o.savedLate?.() } return ok })
  const ok = await Promise.race([answer, new Promise<false>(done => { timer = setTimeout(() => { gone = true; done(false) }, o.waitMs ?? WAIT_MS) })])
  clearTimeout(timer)
  return ok ? 'saved' : 'kept'
}
