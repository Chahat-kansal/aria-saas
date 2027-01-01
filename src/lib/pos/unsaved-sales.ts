/**
 * TILL-FIX-1 P3 — no sale is ever lost between the till and the server.
 *
 * Every sale is written to this device BEFORE it is sent, and leaves the device only when the server
 * has confirmed it AND the steps that follow a sale (points, store credit, commission) have run.
 * The till still shows the receipt first; nothing here is awaited by the sale.
 *
 * WHY NOT THE QUEUE IN lib/pos-offline.ts: that one is replayed through /api/pos/sync-offline, which
 * keeps only ten fields of an item (no options, variants, price changes, discounts) and mints its own
 * idempotency key. A till sale that DID reach the server but whose answer was lost would be recorded a
 * second time. These sales are resent to /api/pos/sale, byte for byte, with the key they were first
 * sent with — so createSale() answers with the sale it already has. /pos/mobile drains the other
 * queue, which is why the two do not share a storage key.
 *
 * One storage key PER sale: two tabs of the till cannot overwrite each other's list.
 *
 * Retrying never charges a card: the till records how a sale was paid, it does not take the payment.
 */
import { isNewer, NEWER_SAID, QUEUE_VERSION, UNREADABLE_SAID } from '@/lib/offline-version'

export const UNSAVED_PREFIX = 'aria_pos_unsaved_sale:'
/** No answer for this long = not saved yet. The request is left running; a late answer still counts. */
export const SEND_TIMEOUT_MS = 20_000
/** An entry marked `sending` this long ago belongs to a closed tab or a reload, not to a live request. */
const ORPHAN_MS = SEND_TIMEOUT_MS + 5_000
const BACKOFF_MS = [5_000, 15_000, 30_000, 60_000]

/** What the after-sale steps need. Plain data: it has to survive a reload. */
export interface AfterSaleContext {
  business_id: string | null
  receipt_id: string
  total: number
  item_count: number
  payment_method: string
  customer: { id: string; name: string | null } | null
  served_by: string | null
  outlet_id: string | null
  table_label: string | null
  redemption: { rule_id: string | null; points_delta: number; stamps_delta: number; reward_redeemed: string | null } | null
  /** A bill split between people: recorded after the sale, for the group's history. */
  /** POS-2 — the open table or tab this sale paid. */
  bill_id?: string | null
  shares?: Array<{ label: string; amount: number; tip: number; method: 'cash' | 'card' | 'account'; group_member_id?: string | null; group_id?: string | null }>
}

export interface SavedSale { id: string; sale_number?: string | null; [k: string]: unknown }

export interface UnsavedSale {
  /** The sale's idempotency key. */
  ref: string
  /** The exact /api/pos/sale body. */
  body: string
  sold_at: string
  /** sending: a request is out. waiting: will be sent again by itself. refused: the server said no; a person has to look. saved: only the after-sale steps are left. */
  state: 'sending' | 'waiting' | 'refused' | 'saved'
  attempts: number
  last_try: number
  reason: string | null
  sale: SavedSale | null
  after: AfterSaleContext
  /** M62 — kept back until its register is on the server. Not sent yet, so it still says when it was made. */
  held?: boolean
  /** M78 — the shape it was kept in. */
  v?: number
  /** M78 — this page cannot send it, and says why. Only ever on what is shown, never written back. */
  cannot?: true
}

export type Outcome =
  | { kind: 'saved'; sale: SavedSale }
  | { kind: 'waiting' | 'refused'; reason: string }

/** Answers that mean "not now" rather than "no": signed out, still being written, too many requests. */
const NOT_NOW = new Set([401, 408, 409, 425, 429])

export function readAnswer(status: number, data: unknown): Outcome {
  const d = (data && typeof data === 'object' ? data : {}) as { sale?: SavedSale | null; error?: unknown }
  if (status < 400 && !d.error && d.sale && d.sale.id) return { kind: 'saved', sale: d.sale }
  const said = typeof d.error === 'string' && d.error.trim() ? d.error.trim() : null
  if (status === 401) return { kind: 'waiting', reason: 'This till is signed out. Sign in again and it will be saved.' }
  if (status >= 400 && status < 500 && !NOT_NOW.has(status)) return { kind: 'refused', reason: said ?? `The server refused it (${status}).` }
  return { kind: 'waiting', reason: said ?? 'The server had a problem. It will be tried again.' }
}

/** The first send is the body as rung up; a later one also says when the sale really happened. */
export function bodyFor(s: Pick<UnsavedSale, 'body' | 'attempts' | 'sold_at' | 'held'>): string {
  if (s.attempts === 0 && !s.held) return s.body
  try { return JSON.stringify({ ...(JSON.parse(s.body) as Record<string, unknown>), queued_at: s.sold_at }) } catch { return s.body }
}

export interface UnsavedSalesDeps {
  send: (body: string) => Promise<Response>
  /** Runs after the server confirmed. Every step must be safe to run twice. A throw keeps the entry. */
  afterSave: (sale: SavedSale, after: AfterSaleContext) => Promise<void>
  /** Sales rung up under another business stay put until the till is back on it. */
  currentBusiness: () => string | null
  /** M62 — a reason to wait: its register was opened with no signal and is not on the server yet. */
  holdBack?: (body: string) => string | null
}

/** M78 — shown as it is, touched by nothing. Whatever can be told about it is told. */
function notForUs(ref: string, raw: Partial<UnsavedSale> | null, reason: string): UnsavedSale {
  const a = (raw?.after ?? {}) as Partial<AfterSaleContext>
  return {
    ref, body: typeof raw?.body === 'string' ? raw.body : '{}', sold_at: typeof raw?.sold_at === 'string' ? raw.sold_at : '', state: 'waiting', attempts: 1, last_try: 0, reason, sale: null, cannot: true,
    after: { business_id: a.business_id ?? null, receipt_id: a.receipt_id ?? '', total: a.total ?? NaN, item_count: a.item_count ?? NaN, payment_method: a.payment_method ?? '', customer: a.customer ?? null, served_by: null, outlet_id: null, table_label: null, redemption: null, bill_id: null },
  }
}

export function createUnsavedSales(deps: UnsavedSalesDeps) {
  // The device can refuse to store (private mode, full). The sale is then kept here and still shown.
  const memory = new Map<string, UnsavedSale>()
  const live = new Set<string>()
  const finishing = new Set<string>()
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setInterval> | null = null
  let started = false
  let cached: UnsavedSale[] = []

  const storage = (): Storage | null => { try { return typeof window === 'undefined' ? null : window.localStorage } catch { return null } }

  function read(ref: string): UnsavedSale | null {
    if (memory.has(ref)) return memory.get(ref) ?? null
    try { const raw = storage()?.getItem(UNSAVED_PREFIX + ref); return raw ? JSON.parse(raw) as UnsavedSale : null } catch { return null }
  }
  function write(s: UnsavedSale) {
    try {
      const st = storage(); if (!st) throw new Error('no storage')
      st.setItem(UNSAVED_PREFIX + s.ref, JSON.stringify(s)); memory.delete(s.ref)
    } catch { memory.set(s.ref, s) }
    changed()
  }
  function drop(ref: string) {
    memory.delete(ref)
    try { storage()?.removeItem(UNSAVED_PREFIX + ref) } catch { /* it is confirmed; a stale copy replays to the same sale */ }
    changed()
  }
  function readAll(): UnsavedSale[] {
    const out = new Map<string, UnsavedSale>()
    const st = storage()
    try {
      for (let i = 0; st && i < st.length; i++) {
        const k = st.key(i)
        if (!k?.startsWith(UNSAVED_PREFIX)) continue
        try {
          const s = JSON.parse(st.getItem(k) ?? '') as UnsavedSale
          const ref = k.slice(UNSAVED_PREFIX.length)
          if (isNewer('sale', s)) out.set(ref, notForUs(ref, s, NEWER_SAID))
          else if (s && s.ref && s.body) out.set(s.ref, s)
          else out.set(ref, notForUs(ref, s, UNREADABLE_SAID))
        } catch { console.error('[unsaved-sales] unreadable entry left in place:', k); out.set(k.slice(UNSAVED_PREFIX.length), notForUs(k.slice(UNSAVED_PREFIX.length), null, UNREADABLE_SAID)) }
      }
    } catch { /* storage gone: memory still answers */ }
    memory.forEach((s, ref) => out.set(ref, s))
    return Array.from(out.values()).sort((a, b) => a.sold_at.localeCompare(b.sold_at))
  }
  function changed() {
    const next = readAll()
    // Nothing before and nothing now: same array, no render. Every till without a problem is this case.
    if (cached.length > 0 || next.length > 0) { cached = next; listeners.forEach(l => l()) }
    if (started && cached.length > 0 && !timer) timer = setInterval(tick, 5_000)
    if (cached.length === 0 && timer) { clearInterval(timer); timer = null }
  }

  async function finish(ref: string) {
    const s = read(ref)
    if (!s || isNewer('sale', s) || s.state !== 'saved' || !s.sale || finishing.has(ref)) return
    finishing.add(ref)
    try { await deps.afterSave(s.sale, s.after); drop(ref) }
    catch (e) {
      console.error('[unsaved-sales] after-sale steps failed, will run again:', (e as Error)?.message)
      write({ ...s, reason: 'The sale is saved. Points or store credit still have to be updated.' })
    }
    finally { finishing.delete(ref) }
  }

  function settle(ref: string, o: Outcome) {
    const s = read(ref)
    if (!s || s.state === 'saved') return // another answer, or another tab, got there first
    if (o.kind === 'saved') { write({ ...s, state: 'saved', sale: o.sale, reason: null }); void finish(ref); return }
    write({ ...s, state: o.kind, reason: o.reason })
  }

  function attempt(ref: string): void {
    const s = read(ref)
    if (!s || isNewer('sale', s) || s.state === 'saved' || live.has(ref)) return
    const wait = deps.holdBack?.(s.body) ?? null
    if (wait) { if (s.reason !== wait || s.state !== 'waiting') write({ ...s, state: 'waiting', reason: wait, held: true }); return }
    live.add(ref)
    const body = bodyFor(s)
    const tried = { ...s, state: 'sending' as const, attempts: s.attempts + 1, last_try: Date.now() }
    write(tried)
    let answered = false
    const giveUp = setTimeout(() => {
      if (answered) return
      live.delete(ref)
      settle(ref, { kind: 'waiting', reason: 'No answer from the server yet.' })
    }, SEND_TIMEOUT_MS)
    const done = (o: Outcome) => {
      answered = true
      clearTimeout(giveUp)
      // An answer to an older request must not undo what a newer one found — unless it says "saved".
      const now = read(ref)
      if (o.kind !== 'saved' && now && now.attempts !== tried.attempts) return
      live.delete(ref)
      settle(ref, o)
    }
    let req: Promise<Response>
    try { req = deps.send(body) } catch (e) { req = Promise.reject(e) }
    req.then(async r => {
      let data: unknown = null
      try { data = await r.json() } catch { /* not JSON: read as a server problem */ }
      done(readAnswer(r.status, data))
    }, () => done({ kind: 'waiting', reason: 'No connection.' }))
  }

  const mine = (s: UnsavedSale) => s.after.business_id === null || s.after.business_id === deps.currentBusiness()

  function tick() {
    const now = Date.now()
    for (const s of readAll()) {
      if (s.cannot || !mine(s)) continue
      if (s.state === 'saved') { void finish(s.ref); continue }
      if (s.state === 'refused' || live.has(s.ref)) continue
      const wait = s.state === 'sending' ? ORPHAN_MS : BACKOFF_MS[Math.min(s.attempts, BACKOFF_MS.length) - 1] ?? 0
      if (now - s.last_try >= wait) attempt(s.ref)
    }
  }
  /** The Retry button, and the connection coming back: everything this business has, refused ones only when asked. */
  function retryNow(includeRefused: boolean) {
    for (const s of readAll()) {
      if (s.cannot || !mine(s)) continue
      if (s.state === 'saved') void finish(s.ref)
      else if (s.state === 'waiting' || (s.state === 'refused' && includeRefused)) attempt(s.ref)
    }
  }
  const onOnline = () => retryNow(false)
  const onStorage = (e: StorageEvent) => { if (!e.key || e.key.startsWith(UNSAVED_PREFIX)) changed() }

  /**
   * POS-1 — a sale refused because its gift card or store credit could not pay: the customer has gone, or
   * paid another way. Nothing was taken from the card, so the same sale is sent again with that tender.
   */
  function payAnotherWay(ref: string, method: 'cash' | 'card') {
    const s = read(ref)
    if (!s || s.state !== 'refused' || !paidByBalance(s)) return
    try {
      const body = { ...(JSON.parse(s.body) as Record<string, unknown>), payment_method: method, split_cash: null, split_card: null, cash_tendered: null, change_given: null }
      for (const k of ['gift_card_code', 'gift_card_amount', 'split_payments']) delete (body as Record<string, unknown>)[k]
      write({ ...s, body: JSON.stringify(body), state: 'waiting', reason: null, after: { ...s.after, payment_method: method } })
      attempt(ref)
    } catch { console.error('[unsaved-sales] could not change how a sale was paid:', ref) }
  }

  /** POS-2 — a bill two tills took money for. The money went back to the customer, so there is no sale to keep. */
  function givenBack(ref: string) { const s = read(ref); if (s?.state === 'refused' && s.after.bill_id) drop(ref) }

  const registerOf = (s: UnsavedSale): string | null => { try { return (JSON.parse(s.body) as { session_id?: string | null }).session_id ?? null } catch { return null } }
  /** M62 — sales of one register the server does not have yet. It is not closed before they are in. */
  const notInYet = (sessionId: string) => readAll().filter(s => s.state !== 'saved' && registerOf(s) === sessionId).length
  /** M62 — this till's register turned out to be the one already open. Only sales that were never sent are moved. */
  function moveRegister(from: string, to: string) {
    for (const s of readAll()) if (!s.cannot && s.state !== 'saved' && s.attempts === 0 && registerOf(s) === from) write({ ...s, body: JSON.stringify({ ...(JSON.parse(s.body) as Record<string, unknown>), session_id: to }) })
  }

  return {
    payAnotherWay,
    givenBack,
    notInYet,
    moveRegister,
    /** Called by the sale after the receipt is up. Stores, then sends, in the same tick. */
    add(ref: string, body: string, after: AfterSaleContext) {
      write({ v: QUEUE_VERSION.sale, ref, body, sold_at: new Date().toISOString(), state: 'waiting', attempts: 0, last_try: 0, reason: null, sale: null, after })
      attempt(ref)
    },
    retryNow,
    tick,
    start() {
      if (started) return
      started = true
      window.addEventListener('online', onOnline)
      window.addEventListener('storage', onStorage)
      changed()
      if (cached.length > 0) tick()
    },
    stop() {
      started = false
      window.removeEventListener('online', onOnline)
      window.removeEventListener('storage', onStorage)
      if (timer) { clearInterval(timer); timer = null }
    },
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
    all: () => cached,
  }
}
export type UnsavedSales = ReturnType<typeof createUnsavedSales>

/** Paid, wholly or in part, from a gift card, credit note or store credit. */
export function paidByBalance(s: Pick<UnsavedSale, 'body'>): boolean {
  try { const b = JSON.parse(s.body) as { gift_card_code?: string; payment_method?: string }; return !!b.gift_card_code || b.payment_method === 'preload' } catch { return false }
}

/** What staff are told about. A first send that is still in flight is not a problem yet. */
export function toShow(all: UnsavedSale[]): UnsavedSale[] {
  return all.filter(s => s.state === 'waiting' || s.state === 'refused' || (s.state === 'sending' && s.attempts > 1) || (s.state === 'saved' && !!s.reason))
}
