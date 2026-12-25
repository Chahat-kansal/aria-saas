'use client'
/** POS-2 — the till's side of open tables and tabs: the list, what is still on its way, and one call per action. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createBillOutbox, type BillOutbox, type BillOrder, type WaitingOrder } from '@/lib/pos/bill-outbox'
import type { UnsavedSale, UnsavedSales } from '@/lib/pos/unsaved-sales'
import { newId, toSend, type HoldRule, type OrderLine } from '@/lib/pos/bill-cart'
import { joinTables } from '@/lib/pos/kitchen-text'

export interface BillLineView { id: string; product_id: string | null; product_name: string; product_sku: string | null; quantity: number; unit_price: number; discount_percent: number | null; tax_rate: number | null; tax_code_id: string | null; line_total: number; modifiers: unknown; item_notes: string | null; seat_number: number | null; course: number | null; variant_id: string | null; variant_name: string | null; created_at: string; sent_at: string | null; ready: boolean; /** Still on this device. */ pending?: boolean; hold?: boolean }
export interface Bill { id: string; number: string | null; name: string | null; table_id: string | null; /** Every table it is on. */ table_ids?: string[]; label: string; covers: number | null; opened_at: string; customer_id: string | null; total: number; paid: number; part_payments: Array<{ method: string; amount: number; tip: number; at: string }>; lines: BillLineView[]; pending?: boolean }
export interface TableView { id: string; label: string; status: string; seats: number; bill_id: string | null; section: string }
export interface Target { bill_id: string | null; table_id: string | null; name: string | null; label: string }

/** Every table a bill is on. A list saved before a bill could have several has only the one. */
export const tablesOn = (b: Pick<Bill, 'table_id' | 'table_ids'>): string[] => b.table_ids?.length ? b.table_ids : b.table_id ? [b.table_id] : []
const CACHE = 'aria_pos_open_bills:'
const r2 = (n: number) => Math.round(n * 100) / 100
const say = (n: string) => (/^\d+[a-z]?$/i.test(n.trim()) ? 'Table ' + n.trim() : n.trim())

/** The server's list with what this device has not managed to send yet laid over it. */
export function withWaiting(bills: Bill[], waiting: WaitingOrder[], paid: Map<string, number> = new Map()): Bill[] {
  let out = bills.map(b => ({ ...b, lines: [...b.lines] }))
  for (const w of waiting) {
    const o = w.order, seen = new Set(out.flatMap(b => b.lines.map(l => l.id)))
    let b = out.find(x => x.id === o.bill_id) ?? (o.table_id ? out.find(x => tablesOn(x).includes(o.table_id!)) : undefined)
    if (!b) { b = { id: o.bill_id, number: null, name: o.name, table_id: o.table_id, table_ids: [...(o.table_id ? [o.table_id] : []), ...(o.more_table_ids ?? [])], label: w.label, covers: null, opened_at: new Date(w.at).toISOString(), customer_id: o.customer_id, total: 0, paid: 0, part_payments: [], lines: [], pending: true }; out.push(b) }
    for (const l of o.lines) if (!seen.has(l.id)) {
      const line_total = r2(l.unit_price * l.quantity * (1 - l.discount_percent / 100))
      if ((paid.get(l.id) ?? 0) >= l.quantity) continue
      b.lines.push({ ...l, line_total, created_at: new Date(w.at).toISOString(), sent_at: null, ready: false, pending: true }); b.total = r2(b.total + line_total)
    }
  }
  // Paid on this till, not saved on the server yet: it must not be offered for payment again.
  if (paid.size > 0) out = out.flatMap(b => {
    if (!b.lines.some(l => paid.has(l.id))) return b.lines.length === 0 && b.pending ? [] : [b]
    const lines = b.lines.flatMap(l => { const q = l.quantity - (paid.get(l.id) ?? 0); return q > 0 ? [{ ...l, quantity: q, line_total: r2((l.line_total * q) / l.quantity) }] : [] })
    return lines.length ? [{ ...b, lines, total: r2(lines.reduce((s, l) => s + l.line_total, 0)), paid: 0, part_payments: [] }] : []
  })
  return out
}
/** The bill lines covered by sales this till is still sending. */
function linesPaid(sales: UnsavedSale[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const s of sales) if (s.after.bill_id) try { for (const i of (JSON.parse(s.body) as { items: Array<{ line_id?: string; quantity: number }> }).items) if (i.line_id) out.set(i.line_id, (out.get(i.line_id) ?? 0) + i.quantity) } catch { /* it is shown in the unsaved bar */ }
  return out
}

export function useOpenBills(o: { on: boolean; businessId: string | null; servedBy: string; outletId: string | null; posUserId: string | null; sessionId: string | null; sales: UnsavedSales }) {
  const [server, setServer] = useState<Bill[]>([])
  const [tables, setTables] = useState<TableView[]>([])
  const [waiting, setWaiting] = useState<WaitingOrder[]>([])
  const [stale, setStale] = useState<string | null>(null)
  const [target, setTargetOnly] = useState<Target | null>(null)
  /** The party's other tables, for an order that is not sent yet. They go with the table they were added to. */
  const [more, setMore] = useState<{ to: string; ids: string[] } | null>(null)
  const setTarget = useCallback((t: Target | null) => { setTargetOnly(t); setMore(null) }, [])
  const [sheet, setSheet] = useState<null | { view: 'list' | 'choose' } | { view: 'bill'; id: string } | { view: 'tables'; bill: string | null; table: string }>(null)
  const [lineAt, setLineAt] = useState<number | null>(null)
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null)
  const opts = useRef(o); opts.current = o
  const { on, businessId, sales } = o
  const looked = useRef(false)
  const [paid, setPaid] = useState<Map<string, number>>(new Map())
  useEffect(() => {
    if (!on) return
    const read = () => setPaid(p => { const n = linesPaid(sales.all()); return n.size === 0 && p.size === 0 ? p : n })
    read(); return sales.subscribe(read)
  }, [on, sales])

  const load = useCallback(async () => {
    const biz = opts.current.businessId
    if (!biz) return
    try {
      const [b, t] = await Promise.all([fetch('/api/pos/open-bills', { cache: 'no-store' }), fetch('/api/pos/tables', { cache: 'no-store' })])
      const [bd, td] = [await b.json().catch(() => null), await t.json().catch(() => null)]
      if (!b.ok || !Array.isArray(bd?.bills)) throw new Error(b.status === 401 ? 'This till is signed out.' : 'The list could not be read.')
      if (bd.business_id && bd.business_id !== biz) return // the owner switched business while this was on its way
      const list = bd.bills as Bill[]
      const tab: TableView[] = ((td?.tables ?? []) as Array<Record<string, unknown>>).filter(x => (x.element_type ?? 'table') === 'table' || x.element_type === 'bar').map(x => ({ id: String(x.id), label: say(String(x.display_name || x.name || x.table_number || 'Table')), status: String(x.status), seats: Number(x.seats) || 0, bill_id: (x.current_sale_id as string) ?? null, section: String(x.section ?? x.zone ?? '') }))
      setServer(list); if (t.ok) setTables(tab); setStale(null)
      if (!looked.current) { // opened from the Tables page, or from the close-of-day list
        looked.current = true
        const q = new URLSearchParams(window.location.search), at = list.find(x => tablesOn(x).includes(q.get('table_id') ?? ''))
        if (at) setSheet({ view: 'bill', id: at.id }); else if (q.get('tabs')) setSheet({ view: 'list' })
      }
      try { localStorage.setItem(CACHE + biz, JSON.stringify({ at: Date.now(), list, tables: tab })) } catch { /* only for when the internet drops */ }
    } catch (e) {
      const why = (e as Error).message
      setStale(why.startsWith('This till') || why.startsWith('The list') ? why : 'No connection. This is the last list this till has.')
    }
  }, [])

  const box = useRef<BillOutbox | null>(null)
  if (!box.current) box.current = createBillOutbox({
    send: body => fetch('/api/pos/open-bills', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }),
    onSaved: (w, a) => {
      if (a.on_new_bill) setNotice({ text: `${w.label} was paid in the meantime. These items are on a new bill.`, bad: true })
      else if (a.tables_taken?.length) setNotice({ text: `${a.tables_taken.join(', ')} already had a bill, so it was not added to ${w.label}.`, bad: true })
      void load()
    },
  })
  useEffect(() => {
    if (!on || !businessId) return
    const b = box.current!
    const off = b.subscribe(() => setWaiting(b.waiting().filter(w => w.business_id === businessId)))
    b.start(); b.setBusiness(businessId)
    setServer([]); setTables([]); setTarget(null)
    try { const c = JSON.parse(localStorage.getItem(CACHE + businessId) ?? 'null'); if (c?.list) { setServer(c.list); setTables(c.tables ?? []) } } catch { /* start empty */ }
    void load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load() }, 30_000)
    return () => { off(); b.stop(); clearInterval(t) }
  }, [on, businessId, load, setTarget])
  useEffect(() => { if (sheet) void load() }, [sheet, load])
  useEffect(() => { if (!notice || notice.bad) return; const t = setTimeout(() => setNotice(null), 4000); return () => clearTimeout(t) }, [notice])

  const bills = useMemo(() => withWaiting(server, waiting, paid), [server, waiting, paid])

  /** Something other than taking an order: it needs the server's answer. Null = done. */
  const act = useCallback(async (body: Record<string, unknown>): Promise<{ error: string | null; data: Record<string, unknown> }> => {
    try {
      const r = await fetch('/api/pos/open-bills', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pos_user_id: opts.current.posUserId, session_id: opts.current.sessionId, ...body }) })
      const d = await r.json().catch(() => ({}))
      // It is saved. Wait a moment for the new list so the screen is right, but a slow list must not lock the buttons.
      await Promise.race([load(), new Promise(ok => setTimeout(ok, 2500))])
      return r.ok ? { error: null, data: d } : { error: d.error ?? 'This was not saved. Try again.', data: d }
    } catch { return { error: 'No connection, so this was not done. Orders and payments still work: try this again when the till is online.', data: {} } }
  }, [load])

  const moreFor = useCallback((tableId: string | null | undefined): string[] => more && more.to === tableId ? more.ids : [], [more])
  /** "Tables 4 + 5" when others were added to this table; otherwise the name as it was. */
  const nameWith = useCallback((tableId: string | null | undefined, name: string): string => {
    const ids = moreFor(tableId)
    return ids.length === 0 ? name : joinTables([say(name), ...ids.map(i => tables.find(t => t.id === i)?.label)]) ?? name
  }, [moreFor, tables])

  /** The order leaves the till here. It is on the device before anything is sent. */
  const send = useCallback((cart: OrderLine[], to: Target, rule: HoldRule, note?: string | null): boolean => {
    const { businessId: biz, servedBy, outletId } = opts.current
    const lines = toSend(cart, rule)
    if (!biz || lines.length === 0) return false
    const open = bills.find(b => b.id === to.bill_id) ?? (to.table_id ? bills.find(b => tablesOn(b).includes(to.table_id!)) : undefined)
    const others = open ? [] : moreFor(to.table_id)
    const order: BillOrder = { op: 'add', bill_id: open?.id ?? to.bill_id ?? newId(), send_id: newId(), table_id: open?.table_id ?? to.table_id, ...(others.length > 0 ? { more_table_ids: others } : {}), name: open ? open.name : to.name, served_by: servedBy || null, outlet_id: outletId, customer_id: null, note: note || null, lines }
    box.current!.add({ business_id: biz, label: open?.label ?? to.label, order, cart: cart.filter(i => !i.bill) })
    const held = lines.filter(l => l.hold).length
    setNotice({ text: `${open?.label ?? to.label}: ${held === lines.length ? 'saved, on hold' : held ? `sent, ${held} on hold` : 'sent'}` })
    return true
  }, [bills, moreFor])

  const billForTable = useCallback((tableId: string) => bills.find(b => tablesOn(b).includes(tableId)) ?? null, [bills])
  return { moreFor, nameWith, setMore, on, bills, tables, waiting, stale, target, setTarget, sheet, setSheet, lineAt, setLineAt, notice, setNotice, load, act, send, billForTable, retry: () => void box.current!.retry(), takeBack: (ref: string) => box.current!.takeBack(ref) }
}
export type OpenBills = ReturnType<typeof useOpenBills>
