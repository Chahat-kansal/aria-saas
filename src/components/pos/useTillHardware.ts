'use client'
/**
 * M66 — the till's printer and drawer. The till page calls sold() after the receipt is on the screen and the sale is kept, and
 * never waits for it. A printer that fails says so in a bar; the sale does not know.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { kickDrawer, onTillPrinters, printerFor, tillPrinters, type PrintResult } from '@/lib/hardware/till-printers'
import { printSale } from '@/lib/pos/thermal-receipt'
import { createDocketPrinter, kitchenReader } from '@/lib/pos/kitchen-dockets'
import { addToNote, writeDown, type RegisterOutbox } from '@/lib/pos/register-outbox'
import { announce } from '@/lib/pos/announce'
import type { Seller } from '@/lib/pos/invoice'

export type HardwareTrouble = { what: 'receipt' | 'drawer'; why: string; /** No printer picked on this till yet. */ none?: boolean }
export interface OpenDrawerInput { businessId: string | null; posUserId: string | null; reason: string; managerToken?: string | null; sent: () => void }

/** Written down on the till first, then opened, then sent. A drawer cannot be opened from here without a line in the log. */
export async function openDrawerFor(o: OpenDrawerInput): Promise<{ ok: boolean; error?: string }> {
  if (!o.businessId) return { ok: false, error: 'The till is still loading. Try again in a moment.' }
  const ref = writeDown({ business_id: o.businessId, entry: 'drawer_opened', reason: o.reason, pos_user_id: o.posUserId, manager_token: o.managerToken ?? null })
  const r = await kickDrawer()
  addToNote(ref, r.ok ? { opened: true } : { opened: false, why: r.error ?? null })
  if (r.ok) announce({ kind: 'drawer' })
  o.sent()
  return r
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sale = any
export function useTillHardware(o: { register: RegisterOutbox; businessId: string | null; posUserId: string | null; businessName: string | null; seller?: Seller | null; mayOpenDrawer: boolean }) {
  const now = useRef(o); now.current = o
  const [trouble, setTrouble] = useState<HardwareTrouble | null>(null)
  const [kitchen, setKitchen] = useState<{ waiting: number; problem: string | null }>({ waiting: 0, problem: null })
  const [asking, setAsking] = useState(false)
  const last = useRef<Sale | null>(null)
  const auto = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null)

  const print = useCallback(async (sale: Sale) => {
    last.current = sale
    const r: PrintResult = await printSale(sale, now.current.seller, now.current.businessName)
    setTrouble(r.ok ? null : { what: 'receipt', why: r.error ?? '', none: r.trouble === 'none' })
    return r
  }, [])
  const drawer = useCallback(async () => { const r = await kickDrawer(); setTrouble(t => r.ok ? (t?.what === 'drawer' ? null : t) : { what: 'drawer', why: r.error ?? '' }); return r }, [])

  const docketsRef = useRef<ReturnType<typeof createDocketPrinter> | null>(null)
  if (!docketsRef.current) docketsRef.current = createDocketPrinter({ load: kitchenReader(), onState: setKitchen })
  useEffect(() => {
    const d = docketsRef.current!
    const set = () => (printerFor('kitchen') ? d.start() : (d.stop(), setKitchen(k => (k.problem ? { waiting: 0, problem: null } : k))))
    set(); const off = onTillPrinters(set)
    return () => { off(); d.stop(); if (auto.current) clearTimeout(auto.current.timer) }
  }, [])

  const act = useMemo(() => ({
    /** After the sale is on the screen and kept. Returns at once. */
    sold(sale: Sale, cash: boolean) {
      last.current = sale
      const p = printerFor('receipt'); if (!p || p.how === 'window') return
      const t = tillPrinters()
      if (cash && t.drawer !== false) void drawer()
      if (!t.everySale) return
      // The number comes back with the server's answer. With no signal the receipt does not wait for it.
      if (auto.current) clearTimeout(auto.current.timer)
      auto.current = { id: sale.id, timer: setTimeout(() => { auto.current = null; void print(sale) }, 3_000) }
    },
    /** The server has it. */
    saved(receiptId: string, sale: Sale) {
      if (last.current?.id === receiptId) last.current = { ...last.current, ...sale, cartSnapshot: last.current.cartSnapshot, customerSnapshot: last.current.customerSnapshot }
      if (auto.current?.id === receiptId) { clearTimeout(auto.current.timer); auto.current = null; void print(last.current) }
      if (printerFor('kitchen')) void docketsRef.current!.look()
    },
    print, drawer,
    printLast: () => { if (last.current) void print(last.current); else setTrouble({ what: 'receipt', why: 'There is no sale from this session to print. Older receipts are in Sales history.' }) },
    /** Cash goes back to a customer. */
    opened: () => { const p = printerFor('receipt'); if (p && p.how !== 'window' && tillPrinters().drawer !== false) void drawer() },
    askDrawer: () => setAsking(true),
    kitchenNow: () => void docketsRef.current!.look(),
  }), [print, drawer])
  return { ...act, view: { trouble, clear: () => setTrouble(null), kitchen, asking, closeAsk: () => setAsking(false), mayOpen: o.mayOpenDrawer, businessId: o.businessId, posUserId: o.posUserId, sent: o.register.pump } }
}
export type TillHardware = ReturnType<typeof useTillHardware>
