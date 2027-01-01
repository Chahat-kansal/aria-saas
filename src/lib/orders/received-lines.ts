/** M116 — the lines of an order as single units, for every screen and route that receives one. Server only. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { allRowsFor } from '@/lib/pos/read-all'
import { caseSize, unitCostOf, unitsOrdered, type OrderLineFigures } from './case-lines'

export interface UnitLine {
  id: string; order_id: string; product_id: string | null; product_name: string
  /** Single units; null when the size of a case is not recorded. */
  units: number | null
  /** What one costs; null when not known. */
  unit_cost: number | null
  size: number | null
  cases: number
  raw: OrderLineFigures
}
type Row = OrderLineFigures & { id: string; order_id: string; product_id: string | null; product_name: string | null }

/** `sizes`: case sizes somebody has just told us, by product. They win over a missing one. */
export async function linesInUnits(db: SupabaseClient, businessId: string, orderIds: string[], sizes: Record<string, number> = {}): Promise<{ lines: UnitLine[]; error: string | null }> {
  if (!orderIds.length) return { lines: [], error: null }
  const { data, error } = await allRowsFor(orderIds, some => db.from('pos_purchase_order_lines')
    .select('id, order_id, product_id, product_name, unit, quantity_cases, quantity_items, quantity, unit_cost, total_cost, confirmed_price, last_purchase_price')
    .eq('business_id', businessId).in('order_id', some).order('sort_order').order('id'))
  if (error) return { lines: [], error: error.message }
  const rows = (data ?? []) as Row[]
  const ids = [...new Set(rows.map(r => r.product_id).filter((x): x is string => !!x))]
  const { data: prods, error: prodErr } = ids.length
    ? await allRowsFor(ids, some => db.from('pos_products').select('id, unit, purchase_uom, purchase_uom_qty').eq('business_id', businessId).in('id', some).order('id'))
    : { data: [], error: null }
  if (prodErr) return { lines: [], error: prodErr.message }
  const known = new Map((prods ?? []).map(p => [p.id as string, caseSize(p)]))
  return {
    error: null,
    lines: rows.map(r => {
      const pid = r.product_id, told = pid ? sizes[pid] : undefined
      const size = (pid ? known.get(pid) : null) ?? (Number.isInteger(told) && told! > 0 ? told! : null)
      const u = unitsOrdered(r, size)
      return { id: r.id, order_id: r.order_id, product_id: pid, product_name: r.product_name ?? 'Item', units: u.ok ? u.units : null, unit_cost: unitCostOf(r, size), size: u.ok ? u.size : size, cases: Math.max(0, Number(r.quantity_cases) || 0), raw: r }
    }),
  }
}
