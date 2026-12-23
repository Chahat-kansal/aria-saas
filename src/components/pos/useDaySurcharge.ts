'use client'
/** POS-2 — the weekend or holiday surcharge on the till: read once with the other rules, worked out as you ring up. */
import { useCallback, useRef, useState } from 'react'
import { dayLines, dayNow, isDayRule, readDayRules, type DayLine, type DayRules, type RuleRow, type Sold, type Venue } from '@/lib/pos/day-surcharge'
import { DAY_SKU } from '@/lib/pos/sale-lines'

export interface RulesAnswer { rules?: unknown[]; venue?: Venue; outlets?: Record<string, Venue> }
export function useDaySurcharge(outletId: string | null) {
  const [got, setGot] = useState<{ rules: DayRules; venue: Venue; outlets: Record<string, Venue> } | null>(null)
  const had = useRef(false)
  /** Venues without a day surcharge set nothing, so nothing about their till changes. */
  const take = useCallback((d: RulesAnswer) => {
    const rows = ((d.rules ?? []) as RuleRow[]).filter(r => isDayRule(r) && r.is_active)
    if (rows.length === 0 && !had.current) return
    had.current = rows.length > 0
    setGot(rows.length ? { rules: readDayRules(rows), venue: d.venue ?? {}, outlets: d.outlets ?? {} } : null)
  }, [])
  const out = outletId ? got?.outlets[outletId] : undefined
  const now = got ? dayNow(got.rules, { timezone: out?.timezone || got.venue.timezone, state: out?.state || got.venue.state }) : null
  const linesFor = (sold: Sold[], discount = 0): DayLine[] => dayLines(now, sold, discount)
  return { take, now, linesFor }
}
const NONE: never[] = []
/** The surcharge as lines of the till's order. They are added when it is paid, never put in the cart. */
export function asCart<T>(lines: DayLine[]): T[] {
  return lines.length === 0 ? NONE : lines.map((l, n) => ({
    product: { id: 'custom-day-' + n, name: l.name, sku: DAY_SKU, barcode: null, price: l.amount, cost_price: 0, tax_rate: l.gstFree ? 0 : 10, stock_quantity: 999, low_stock_threshold: 0, track_stock: false, is_active: true, category_id: null },
    qty: 1, unitPrice: l.amount, discount_percent: 0,
  }) as T)
}
export const isGstFree = (p: { gst_exempt?: boolean | null; tax_rate?: number | null }): boolean => !!p.gst_exempt || (p.tax_rate != null && Number(p.tax_rate) === 0)
