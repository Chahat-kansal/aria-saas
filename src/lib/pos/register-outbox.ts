/**
 * M62 — opening and closing the register with no signal.
 *
 * Same idea and same place as unsaved-sales.ts and bill-outbox.ts: written on this device first, sent, and gone only when the
 * server says yes. The order is the point: open, then that register's sales, then its close. The sales queue is asked
 * (`notInYet`) and told (`holdBack`, `moveRegister`) so the two never pass each other.
 *
 * Arrives once: the till gives an opening its id and a close its exact moment, and the server knows both again.
 *
 * Two people can have done different things to one register while a till had no signal. The server then says what it has, and
 * this becomes a QUESTION on the till. Nothing is sent again until a person has answered.
 */
import type { UnsavedSales } from '@/lib/pos/unsaved-sales'
import type { LateForRegister } from '@/lib/pos/register-sync'
import { isNewer, NEWER_SAID, QUEUE_VERSION } from '@/lib/offline-version'

export const REGISTER_PREFIX = 'aria_pos_register_op:'
/** Online, a person is waiting at the button. After this it is kept and they carry on. */
export const PRESS_WAIT_MS = 8_000
const SEND_TIMEOUT_MS = 20_000

export interface TillSession { id: string; status: string; opening_float: number; opened_at: string; opened_by: string | null }
export type RegisterQuestion =
  | { type: 'open_elsewhere'; other: { id: string; opened_at: string | null; opening_float: number } }
  /** Opened here, joined to another till's register, and closed here. Closing it closes theirs. */
  | { type: 'close_joined' }
  | { type: 'closed_elsewhere'; closed: { id: string; closed_at: string | null; actual_cash_cents: number | null; expected_cash_cents: number | null; variance_cents: number | null } }
  | { type: 'late'; late: LateForRegister; sales: number }
export interface RegisterOp {
  ref: string; kind: 'open' | 'close' | 'note' | 'late'; at: string; business_id: string; session_id: string
  body: Record<string, unknown>
  /** For 'open': what the till shows until the server has it. */
  session?: TillSession
  state: 'sending' | 'waiting' | 'question' | 'refused'; tries: number; last_try: number; reason: string | null
  question?: RegisterQuestion
  /** M78 */
  v?: number
}
type Answer = { status: number; data: Record<string, unknown> | null } | null

export interface RegisterDeps {
  open: (body: never) => Promise<Response>
  close: (body: never) => Promise<Response>
  note: (body: Record<string, unknown>) => Promise<Response>
  sales: () => UnsavedSales | null
  currentBusiness: () => string | null
  staffId?: () => string | null
  /** The server's register changed: read it again. */
  changed: () => void
  say: (text: string) => void
}

const memory = new Map<string, RegisterOp>()
const store = (): Storage | null => { try { return typeof window === 'undefined' ? null : window.localStorage } catch { return null } }
export function registerOps(): RegisterOp[] {
  const out = new Map<string, RegisterOp>(), st = store()
  try {
    for (let i = 0; st && i < st.length; i++) {
      const k = st.key(i); if (!k?.startsWith(REGISTER_PREFIX)) continue
      try { const o = JSON.parse(st.getItem(k) ?? '') as RegisterOp; if (o?.ref && o.kind) out.set(o.ref, isNewer('register', o) ? { ...o, at: String(o.at ?? ''), body: o.body ?? {}, state: 'waiting', question: undefined, reason: NEWER_SAID } : o) } catch { console.error('[register] unreadable entry left in place:', k) }
    }
  } catch { /* memory still answers */ }
  memory.forEach((o, r) => out.set(r, o))
  return [...out.values()].sort((a, b) => a.at.localeCompare(b.at))
}
const listeners = new Set<() => void>()
const tell = () => listeners.forEach(l => l())
function keep(o: RegisterOp) { if (isNewer('register', o)) return; o = { ...o, v: QUEUE_VERSION.register }; try { const st = store(); if (!st) throw new Error('no storage'); st.setItem(REGISTER_PREFIX + o.ref, JSON.stringify(o)); memory.delete(o.ref) } catch { memory.set(o.ref, o) } tell() }
function drop(ref: string) { memory.delete(ref); try { store()?.removeItem(REGISTER_PREFIX + ref) } catch { /* the server knows it again */ } tell() }
const id = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (Number(c) ^ (Math.random() * 16 >> Number(c) / 4)).toString(16)))
const read = (ref: string) => registerOps().find(o => o.ref === ref) ?? null

async function ask(send: () => Promise<Response>, ms: number): Promise<Answer> {
  let t: ReturnType<typeof setTimeout> | undefined
  try {
    const r = await Promise.race([send(), new Promise<never>((_, no) => { t = setTimeout(() => no(new Error('slow')), ms) })])
    return { status: r.status, data: await r.json().catch(() => null) as Record<string, unknown> | null }
  } catch { return null } finally { clearTimeout(t) }
}

/** Something this till has to be able to answer for later. On the device before it returns; sent now if it can be. */
export function writeDown(o: { business_id: string; entry: string; reason?: string; amount?: number | null; pos_user_id?: string | null; manager_token?: string | null; metadata?: Record<string, unknown>; ref?: string; at?: string }): string {
  const ref = o.ref ?? id(), at = o.at ?? new Date().toISOString()
  const { business_id, ...rest } = o
  keep({ ref, kind: 'note', at, business_id, session_id: '', body: { ...rest, ref, at }, state: 'waiting', tries: 0, last_try: 0, reason: null })
  return ref
}
export function addToNote(ref: string, metadata: Record<string, unknown>) { const o = read(ref); if (o) keep({ ...o, body: { ...o.body, metadata: { ...(o.body.metadata as object | undefined), ...metadata } } }) }

/** For a page that is not the till (the close page): sends what was written down, and leaves the register itself to the till. */
export async function sendNotes(businessId: string | null, send: (body: Record<string, unknown>) => Promise<Response>) {
  for (const o of registerOps()) if (o.kind === 'note' && o.business_id === businessId && !isNewer('register', o)) { const a = await ask(() => send(o.body), SEND_TIMEOUT_MS); if (a && a.status < 400) drop(o.ref) }
}

export function createRegisterOutbox(deps: RegisterDeps) {
  let busy = false, again = false, started = false, timer: ReturnType<typeof setInterval> | null = null
  let shown: string | null = null // the register on this till's screen
  const endedHere = new Set<string>(), lateSeen = new Set<string>()
  let pressId: { id: string; float: number } | null = null
  const online = () => typeof navigator === 'undefined' || navigator.onLine !== false
  const mine = () => { const b = deps.currentBusiness(); return b ? registerOps().filter(o => o.business_id === b) : [] }
  const no = (a: Answer) => !!a && a.status >= 400 && a.status < 500 && ![401, 408, 425, 429].includes(a.status)

  function sync() {
    const any = registerOps().length > 0
    if (started && any && !timer) timer = setInterval(() => void pump(false), 5_000)
    if (!any && timer) { clearInterval(timer); timer = null }
  }

  /** What the till shows: the server's register, with what this device did since. */
  function now<T extends TillSession>(server: T | null): T | TillSession | null {
    let s: T | TillSession | null = server
    for (const o of mine()) {
      if (o.kind === 'open' && o.session) s = o.session // also while the question is open: its sales wait for the answer
      else if (o.kind === 'close' && s?.id === o.session_id) s = null
    }
    const openedHere = !!s && mine().some(o => o.kind === 'open' && o.session_id === s!.id)
    if (shown && s?.id !== shown && !endedHere.has(shown) && !openedHere) deps.say('This register was closed on another till.' + (s ? ' Sales now go to the one that is open.' : ''))
    shown = s?.id ?? null
    return s
  }

  async function open(o: { opening_float: number; outlet_id: string | null }): Promise<{ error?: string; session?: TillSession; kept?: boolean }> {
    const biz = deps.currentBusiness()
    // Pressed again after an answer that never came: the same opening, so the same id.
    if (!pressId || pressId.float !== o.opening_float) pressId = { id: id(), float: o.opening_float }
    const at = new Date().toISOString(), body = { ...o, id: pressId.id, opened_at: at }
    const op: RegisterOp = { ref: pressId.id, kind: 'open', at, business_id: biz ?? '', session_id: pressId.id, body, session: { id: pressId.id, status: 'open', opening_float: o.opening_float, opened_at: at, opened_by: null }, state: 'waiting', tries: 0, last_try: 0, reason: null }
    const first = online() && !mine().some(x => x.kind === 'close' || x.kind === 'open') ? await ask(() => deps.open(body as never), PRESS_WAIT_MS) : null
    if (first && first.status < 400) { pressId = null; return {} }
    if (first?.data?.code === 'open_elsewhere') { pressId = null; if (biz) keep({ ...op, state: 'question', question: { type: 'open_elsewhere', other: first.data.open_session as never } }); return {} }
    if (first) return { error: String(first.data?.error ?? 'Failed to open register') }
    if (!biz) return { error: 'Failed to open register — check connection' }
    pressId = null; keep(op); sync(); void pump(false)
    return { session: op.session, kept: true }
  }

  async function close(o: { session_id: string; closing_float: number }): Promise<{ error?: string; kept?: boolean }> {
    const biz = deps.currentBusiness(), at = new Date().toISOString(), body = { ...o, closed_at: at }
    const op: RegisterOp = { ref: id(), kind: 'close', at, business_id: biz ?? '', session_id: o.session_id, body, state: 'waiting', tries: 0, last_try: 0, reason: null }
    const waits = (deps.sales()?.notInYet(o.session_id) ?? 0) > 0 || mine().some(x => x.kind === 'open' || x.kind === 'close')
    const first = online() && !waits ? await ask(() => deps.close(body as never), PRESS_WAIT_MS) : null
    if (!first || first.status < 400 || first.data?.code === 'closed_elsewhere') endedHere.add(o.session_id)
    if (first && first.status < 400) return {}
    if (first?.data?.code === 'closed_elsewhere') { if (biz) keep({ ...op, state: 'question', question: { type: 'closed_elsewhere', closed: first.data.closed_session as never } }); return {} }
    if (first) return { error: String(first.data?.error ?? 'Failed to close register') }
    if (!biz) return { error: 'Failed to close register — check connection' }
    keep(op); sync(); void pump(false)
    return { kept: true }
  }

  const dollars = (c: unknown) => `A$${(Math.abs(Number(c) || 0) / 100).toFixed(2)}`
  async function pump(asked: boolean): Promise<void> {
    if (busy) { again = true; return }
    if (!started) return
    busy = true
    let landed = false
    try {
      let line = false // one register at a time, in order
      for (const o of mine()) {
        if (isNewer('register', o)) { if (o.kind !== 'note') line = true; continue } // nothing after it goes before it
        if (o.kind === 'late' || o.state === 'question') { if (o.kind !== 'late') line = true; continue }
        if (o.kind !== 'note' && line) continue
        if (o.state === 'refused' && !asked) { if (o.kind !== 'note') line = true; continue }
        if (!asked && o.tries > 0 && Date.now() - o.last_try < Math.min(60_000, 5_000 * o.tries)) { if (o.kind !== 'note') line = true; continue }
        if (o.kind === 'close') {
          const n = deps.sales()?.notInYet(o.session_id) ?? 0
          if (n > 0) {
            const why = n === 1 ? 'Waiting for 1 sale that is not saved yet, so the count is right.' : `Waiting for ${n} sales that are not saved yet, so the count is right.`
            if (o.reason !== why) keep({ ...o, state: 'waiting', reason: why })
            line = true; continue
          }
        }
        const tried: RegisterOp = { ...o, state: 'sending', tries: o.tries + 1, last_try: Date.now() }
        keep(tried)
        const a = await ask(() => o.kind === 'open' ? deps.open(o.body as never) : o.kind === 'close' ? deps.close(o.body as never) : deps.note(o.body), SEND_TIMEOUT_MS)
        if (a && a.status < 400) {
          drop(o.ref); if (o.kind !== 'note') landed = true
          if (o.kind === 'open') deps.sales()?.retryNow(false)
          if (o.kind === 'close') { const v = a.data?.variance_cents; deps.say('The register you closed is saved.' + (typeof v === 'number' ? v === 0 ? ' The cash matched.' : ` The cash was ${dollars(v)} ${v < 0 ? 'under' : 'over'} what the sales say.` : '')) }
          continue
        }
        const code = a?.data?.code
        if (o.kind === 'open' && code === 'open_elsewhere') { keep({ ...tried, state: 'question', reason: null, question: { type: 'open_elsewhere', other: a!.data!.open_session as never } }); landed = true }
        else if (o.kind === 'close' && code === 'closed_elsewhere') keep({ ...tried, state: 'question', reason: null, question: { type: 'closed_elsewhere', closed: a!.data!.closed_session as never } })
        else keep({ ...tried, state: no(a) ? 'refused' : 'waiting', reason: no(a) ? String(a!.data?.error ?? `The server refused it (${a!.status}).`) : a?.status === 401 ? 'This till is signed out. Sign in again and it will be sent.' : a ? 'The server had a problem. It will be tried again.' : 'No connection.' })
        if (o.kind !== 'note') line = true
      }
    } finally { busy = false; sync() }
    if (landed) deps.changed()
    if (again) { again = false; void pump(false) }
  }

  /** A person's answer. Resolves to words when it did not work. */
  async function answer(ref: string, what: 'join' | 'try_again' | 'close_theirs' | 'keep_theirs' | 'use_mine' | 'count_again' | 'leave', manager_token?: string): Promise<string | null> {
    const o = read(ref), q = o?.question
    if (!o || !q) return null
    const note = (entry: string, amount: number | null, metadata: Record<string, unknown>) => writeDown({ business_id: o.business_id, entry, amount, pos_user_id: deps.staffId?.() ?? null, metadata: { ...metadata, on_the_till_at: o.at } })
    const done = () => { drop(ref); sync(); void pump(true); deps.changed(); return null }
    if (q.type === 'open_elsewhere') {
      if (what === 'try_again') { keep({ ...o, state: 'waiting', question: undefined, tries: 0 }); await pump(true); return null }
      if (what !== 'join') return null
      note('register_float_not_used', Number(o.body.opening_float) || 0, { session_id: q.other.id })
      deps.sales()?.moveRegister(o.session_id, q.other.id)
      for (const c of registerOps()) if (c.kind === 'close' && c.session_id === o.session_id) keep({ ...c, session_id: q.other.id, body: { ...c.body, session_id: q.other.id }, state: 'question', question: { type: 'close_joined' } })
      endedHere.add(o.session_id); drop(ref); deps.sales()?.retryNow(false); sync(); void pump(true); deps.changed()
      return null
    }
    if (q.type === 'close_joined') {
      if (what === 'close_theirs') { keep({ ...o, state: 'waiting', question: undefined, tries: 0 }); await pump(true); return null }
      note('register_count_not_used', Number(o.body.closing_float) || 0, { session_id: o.session_id }); return done()
    }
    if (q.type === 'late' && what === 'leave') { note('register_late_sales_left', null, { ...q.late, sales: q.sales }); return done() }
    if (q.type === 'closed_elsewhere' && what === 'keep_theirs') { note('register_count_not_used', Number(o.body.closing_float) || 0, { session_id: o.session_id, kept: q.closed }); return done() }
    const seen = q.type === 'late' ? q.late.closed_at : q.type === 'closed_elsewhere' ? q.closed.closed_at : null
    const a = await ask(() => deps.close({ session_id: o.session_id, settle: q.type === 'late' ? 'count_again' : 'use_this_count', ...(q.type === 'late' ? {} : { closing_float: o.body.closing_float }), seen_closed_at: seen, manager_token } as never), SEND_TIMEOUT_MS)
    if (!a) return 'No connection. Nothing was changed.'
    if (a.status < 400) { if (q.type === 'closed_elsewhere') for (const l of registerOps()) if (l.kind === 'late' && l.session_id === o.session_id) drop(l.ref); return done() }
    if (a.data?.code === 'closed_elsewhere' && q.type === 'closed_elsewhere') { keep({ ...o, question: { type: 'closed_elsewhere', closed: a.data.closed_session as never } }); return 'It was changed again in the meantime. These are the new figures.' }
    return String(a.data?.error ?? 'That did not work. Nothing was changed.')
  }

  /** A sale was saved and the server says its register is closed. One question per register, however many sales. */
  function lateSale(late: LateForRegister, saleId: string) {
    if (lateSeen.has(saleId)) return // what follows a sale can run twice
    lateSeen.add(saleId)
    const had = registerOps().find(o => o.kind === 'late' && o.session_id === late.id), biz = deps.currentBusiness()
    if (!biz) return
    const n = had?.question?.type === 'late' ? had.question.sales + 1 : 1
    keep({ ref: had?.ref ?? id(), kind: 'late', at: had?.at ?? new Date().toISOString(), business_id: biz, session_id: late.id, body: {}, state: 'question', tries: 0, last_try: 0, reason: null, question: { type: 'late', late, sales: n } })
  }

  const back = () => { void pump(true).then(() => deps.changed()) }
  const other = (e: StorageEvent) => { if (!e.key || e.key.startsWith(REGISTER_PREFIX)) { sync(); tell() } }
  return {
    open, close, now, answer, lateSale,
    retry: () => pump(true),
    /** Why a sale has to wait, or null. */
    holdBack(saleBody: string): string | null {
      const ops = registerOps(); if (!ops.some(o => o.kind === 'open')) return null // every ordinary sale stops here
      let s: string | null = null; try { s = (JSON.parse(saleBody) as { session_id?: string | null }).session_id ?? null } catch { return null }
      const o = s ? ops.find(x => x.kind === 'open' && x.session_id === s) : null
      return !o ? null : o.state === 'question' ? 'It waits for your answer about the register, above.' : 'It goes in after the register it was sold on is open.'
    },
    start() { if (started) return; started = true; window.addEventListener('online', back); window.addEventListener('storage', other); sync(); void pump(false) },
    stop() { started = false; window.removeEventListener('online', back); window.removeEventListener('storage', other); if (timer) clearInterval(timer); timer = null },
    pump: () => { sync(); void pump(false) },
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
    waiting: mine,
  }
}
export type RegisterOutbox = ReturnType<typeof createRegisterOutbox>
