// @vitest-environment jsdom
/** M78 — what a device keeps says which shape it is in. An older one still goes; one this page does not know stays, is never sent, and says why. */
import fs from 'node:fs'
import vm from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isNewer, NEWER_SAID, QUEUE_VERSION, UNREADABLE_SAID } from './offline-version'
import { createUnsavedSales, toShow, UNSAVED_PREFIX } from './pos/unsaved-sales'
import { createBillOutbox, OUTBOX_PREFIX } from './pos/bill-outbox'
import { createRegisterOutbox, REGISTER_PREFIX, registerOps, writeDown } from './pos/register-outbox'
import { queueSaleV2, readQueue, stuckSales, syncableSales, whyKept, writeQueue } from './pos-offline'
import { kept, sendKept, waitingEntries, writeCheck } from './food/keep'
import { allWrites, canSend, enqueueWrite, waitsForNewer } from './inventory/offline-queue'
import { allTaps, keepTap, sendWaiting, tooNew } from './staff/offline-clock'
import { enqueueDecisionAction, flushQueue, pendingActions } from './owner-app/offline-queue'

type Row = Record<string, unknown>
/** IndexedDB, as little of it as these queues use. */
let stores: Record<string, Map<unknown, Row>>
function fakeIdb() {
  let n = 0
  const req = <T,>(result: T) => { const r: Row = { result }; queueMicrotask(() => (r.onsuccess as (() => void) | undefined)?.()); return r }
  const db = {
    objectStoreNames: { contains: (s: string) => s in stores }, createObjectStore: (s: string) => { stores[s] ??= new Map() },
    transaction: () => {
      const t: Row = { objectStore: (s: string) => { const m = (stores[s] ??= new Map()); return { add: (r: Row) => { const id = r.id ?? ++n; m.set(id, { ...r, id }); return req(id) }, put: (r: Row) => { m.set(r.id, r); return req(r.id) }, delete: (id: unknown) => { m.delete(id); return req(undefined) }, get: (id: unknown) => req(m.get(id)), getAll: () => req([...m.values()].map(r => ({ ...r }))) } } }
      setTimeout(() => (t.oncomplete as (() => void) | undefined)?.(), 0)
      return t
    },
  }
  return { open: () => req(db) }
}
const raw = (k: string) => JSON.parse(localStorage.getItem(k)!) as Row
const after = { business_id: 'b1', receipt_id: 'R', total: 12, item_count: 2, payment_method: 'card', customer: null, served_by: null, outlet_id: null, table_label: null, redemption: null }
const settle = () => new Promise(r => setTimeout(r, 15))
let sent: string[]
beforeEach(() => { localStorage.clear(); stores = { writes: new Map(), clock: new Map(), decision_actions: new Map() }; sent = []; vi.stubGlobal('indexedDB', fakeIdb()); vi.stubGlobal('fetch', async (_u: string, o: { body: string }) => { sent.push(o.body); return new Response('{"ok":true}') }); vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('no number is the shape from before; a higher one, or not a number, is not known here', () => {
  expect([undefined, null, 1, 2, 'x'].map(v => isNewer('sale', { v }))).toEqual([false, false, false, true, true])
  expect(isNewer('phone_sale', { v: 2 })).toBe(false)
})

describe('till sales', () => {
  const box = () => createUnsavedSales({ send: async b => { sent.push(b); return new Response('{"sale":{"id":"s"}}') }, afterSave: async () => {}, currentBusiness: () => 'b1' })
  const row = (ref: string, over: Row) => localStorage.setItem(UNSAVED_PREFIX + ref, JSON.stringify({ ref, body: `{"k":"${ref}"}`, sold_at: '2026-12-26T01:00:00.000Z', state: 'waiting', attempts: 1, last_try: 0, reason: null, sale: null, after, ...over }))
  it('a new one is numbered', () => { const u = createUnsavedSales({ send: () => new Promise(() => {}), afterSave: async () => {}, currentBusiness: () => 'b1' }); u.add('n', '{}', after); expect(raw(UNSAVED_PREFIX + 'n').v).toBe(QUEUE_VERSION.sale) })
  it('older goes; newer and unreadable stay exactly as they were, are never sent, and are shown', async () => {
    row('old', {}); row('new', { v: 9, more: { nested: 1 } }); localStorage.setItem(UNSAVED_PREFIX + 'torn', '{"ref":'); localStorage.setItem(UNSAVED_PREFIX + 'odd', '{"v":1,"note":"no body"}')
    const was = ['new', 'torn', 'odd'].map(k => localStorage.getItem(UNSAVED_PREFIX + k)), u = box()
    u.start(); u.retryNow(true); await settle(); u.retryNow(true); u.moveRegister('a', 'b'); u.payAnotherWay('new', 'cash'); u.givenBack('new'); await settle()
    expect(sent.every(b => b.includes('"old"'))).toBe(true); expect(sent.length).toBeGreaterThan(0)
    expect(localStorage.getItem(UNSAVED_PREFIX + 'old')).toBeNull()
    expect(['new', 'torn', 'odd'].map(k => localStorage.getItem(UNSAVED_PREFIX + k))).toEqual(was)
    const shown = new Map(toShow(u.all()).map(s => [s.ref, s])); u.stop()
    expect(shown.get('new')).toMatchObject({ reason: NEWER_SAID, cannot: true, after: { total: 12 } })
    expect([shown.get('torn')?.reason, shown.get('odd')?.reason]).toEqual([UNREADABLE_SAID, UNREADABLE_SAID])
  })
})

it('phone till: a flat one from before is adapted, a newer one and a broken one are kept and not sent', () => {
  queueSaleV2('a', { items: [], payment_method: 'cash', subtotal: 1, tax_amount: 0, total_amount: 1 })
  expect((JSON.parse(localStorage.getItem('aria_pos_offline_queue')!) as Row[])[0].v).toBe(2)
  const body = { items: [], payment_method: 'cash', subtotal: 1, tax_amount: 0, total_amount: 1 }
  localStorage.setItem('aria_pos_offline_queue', JSON.stringify([{ id: 'v1', items: [{ name: 'Tea', quantity: 1, unit_price: 4, line_total: 4 }], total_amount: 4 }, { ref: 'v2', attempts: 0, body }, { v: 9, ref: 'v9', attempts: 0, body }, { strange: true }]))
  for (let i = 0; i < 2; i++) { // and the same after it has been written back
    const q = readQueue()
    expect(q).toHaveLength(4); expect(syncableSales(q).map(s => s.ref)).toEqual(['v1', 'v2']); expect(stuckSales(q)).toHaveLength(2)
    expect(q[3].raw).toEqual({ strange: true }); expect(whyKept(q)).toBe(NEWER_SAID)
    writeQueue(q)
  }
  localStorage.setItem('aria_pos_offline_queue', '[{"ref":"half')
  queueSaleV2('b', body)
  expect(readQueue().map(s => s.raw ?? s.ref)).toEqual(['[{"ref":"half', 'b'])
})

it('table orders', async () => {
  const order = { op: 'add', bill_id: 'B', send_id: 's', table_id: null, name: null, served_by: null, outlet_id: null, customer_id: null, lines: [] } as never
  localStorage.setItem(OUTBOX_PREFIX + 'n', JSON.stringify({ v: 9, ref: 'n', at: 1, business_id: 'b1', label: 'T1', order, state: 'refused', tries: 0, last_try: 0, reason: null, cart: [] }))
  const b = createBillOutbox({ send: async x => { sent.push(x); return new Response('{"bill_id":"B","sent":1}') }, onSaved: () => {} })
  b.setBusiness('b1'); b.start(); b.add({ business_id: 'b1', label: 'T2', order, cart: [] }); expect(raw(OUTBOX_PREFIX + 's').v).toBe(1)
  await settle(); await b.retry(); expect(sent).toHaveLength(1)
  expect(b.waiting()).toMatchObject([{ ref: 'n', reason: NEWER_SAID }]); expect(b.takeBack('n')).toBeNull(); expect(raw(OUTBOX_PREFIX + 'n').v).toBe(9); b.stop()
})

it('the register: a close from a newer version waits, and nothing after it goes before it', async () => {
  const op = (ref: string, over: Row) => localStorage.setItem(REGISTER_PREFIX + ref, JSON.stringify({ ref, kind: 'close', at: '2026-12-26T01:00:00Z', business_id: 'b1', session_id: 'r1', body: { closing_float: 5 }, state: 'waiting', tries: 0, last_try: 0, reason: null, ...over }))
  op('n', { v: 9 }); op('later', { at: '2026-12-26T02:00:00Z', session_id: 'r2' })
  const was = localStorage.getItem(REGISTER_PREFIX + 'n'), go = async (x: unknown) => { sent.push(JSON.stringify(x)); return new Response('{}') }
  const r = createRegisterOutbox({ open: go, close: go, note: go, sales: () => null, currentBusiness: () => 'b1', changed: () => {}, say: () => {} })
  writeDown({ business_id: 'b1', entry: 'x', ref: 'note' }); expect(raw(REGISTER_PREFIX + 'note').v).toBe(1)
  r.start(); await settle(); await r.retry(); r.stop()
  expect(sent).toHaveLength(1); expect(sent[0]).toContain('"entry":"x"')
  expect(registerOps().find(o => o.ref === 'n')?.reason).toBe(NEWER_SAID); expect(localStorage.getItem(REGISTER_PREFIX + 'n')).toBe(was)
})

it('food checks', async () => {
  const check = (id: string) => ({ id, made_at: '2026-12-26T01:00:00Z', at: '2026-12-26T01:00:00Z', kind: 'fridge', name: 'Fridge' }) as never
  vi.stubGlobal('fetch', async () => { throw new Error('down') })
  expect(await writeCheck({ me: 'a', by: 'A', check: check('1') })).toBe('kept'); expect(raw('aria_food_kept:1').v).toBe(1)
  localStorage.setItem('aria_food_kept:0', JSON.stringify({ v: 9, me: 'a', by: 'A', check: { ...(check('0') as Row), made_at: '2026-12-26T00:00:00Z' } }))
  const go = vi.fn(async () => new Response('{}')); vi.stubGlobal('fetch', go)
  expect(await sendKept('a')).toBe(0); expect(go).not.toHaveBeenCalled()
  expect(kept().find(k => k.check.id === '0')?.newer).toBe(NEWER_SAID); expect(waitingEntries('a')).toHaveLength(1); expect(raw('aria_food_kept:0').v).toBe(9)
})

it('stock app', async () => {
  await enqueueWrite({ endpoint: '/x', method: 'POST', payload: {}, label: 'Waste', client_ts: 1 })
  stores.writes.set(99, { id: 99, v: 9, endpoint: '/y', method: 'POST', payload: {}, label: 'Count', client_ts: 2, status: 'pending' })
  const all = await allWrites()
  expect(all.map(w => w.v)).toEqual([1, 9]); expect(all.filter(canSend)).toHaveLength(1); expect(all.filter(waitsForNewer)).toHaveLength(1)
  expect(canSend({ ...all[0], v: undefined })).toBe(true)
})

it('clock taps, from the page and from the worker that sends them when the app is closed', async () => {
  const tap = (id: string, at: string) => ({ id, url: 'https://x.test/clock', body: { id }, action: 'in' as const, device_at: at })
  await keepTap(tap('1', '2026-12-26T01:00:00Z')); expect(stores.clock.get('1')?.v).toBe(1)
  stores.clock.set('2', { ...tap('2', '2026-12-26T02:00:00Z'), v: 9 }); await keepTap(tap('3', '2026-12-26T03:00:00Z'))
  expect(await sendWaiting()).toBe(1); expect(sent).toEqual(['{"id":"1"}'])
  expect((await allTaps()).filter(tooNew).map(t => t.id)).toEqual(['2']); expect(stores.clock.get('3')?.done).toBeUndefined()
  const on: Record<string, (e: unknown) => void> = {}, code = fs.readFileSync('public/staff-sw.js', 'utf8')
  expect(code).toContain(`const CLOCK_VERSION = ${QUEUE_VERSION.clock};`)
  vm.runInNewContext(code, { self: { location: { origin: 'https://x.test' }, addEventListener: (t: string, f: (e: unknown) => void) => { on[t] = f }, clients: { matchAll: async () => [] }, registration: {} }, caches: {}, fetch: globalThis.fetch, indexedDB, Response, Headers, Request, URL, Date, console, Promise, Object, String })
  let done: Promise<unknown> = Promise.resolve(); on.sync({ tag: 'staff-clock', waitUntil: (p: Promise<unknown>) => { done = p } }); await done
  expect(sent).toHaveLength(1); expect(stores.clock.size).toBe(3)
})

it('the owner’s yes and no', async () => {
  await enqueueDecisionAction({ business_id: 'b1', decision_id: 'd1', decision_title: 'T', action: 'approve' }, false)
  stores.decision_actions.set(99, { id: 99, v: 9, business_id: 'b1', decision_id: 'd2', action: 'approve' })
  expect((await pendingActions())[0].v).toBe(1)
  expect(await flushQueue()).toEqual({ sent: 1, already_handled: 0, failed: 1 }); expect([...stores.decision_actions.keys()]).toEqual([99])
})
