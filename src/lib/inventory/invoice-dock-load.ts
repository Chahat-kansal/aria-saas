import { allRowsFor, allRows } from '@/lib/pos/read-all'
import type { SupabaseClient } from '@supabase/supabase-js'

// MB2 INVOICE-VS-DOCK — the READ side. Loads the dock (PO lines + received qty + the next count)
// and supplier names. Reads only; never writes stock, cost or money.
//
// ⚠ pos_purchase_orders has NO supplier_name column (live information_schema, 19 Dec 2026) — it
// carries supplier_id → pos_suppliers.name. Three readers selected `supplier_name` from it and so
// got a PostgREST error back as `data: null`, i.e. silently zero rows (RULE 7):
//   exception-agent.ts (short_delivery scan) — fixed in MB2 P1 via this helper
//   buying.ts deliveryAccuracyGroundTruth    — listed, not fixed (outside MB2's declared files)
//   reports.ts rReceivedVsOrdered            — listed, not fixed (also selects po_number/total_amount)

/** supplier_id → pos_suppliers.name for one business. Missing ids are simply absent. Throws on a read error. */
export async function supplierNamesFor(
  sb: SupabaseClient,
  businessId: string,
  supplierIds: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const ids = Array.from(new Set(supplierIds.filter((s): s is string => typeof s === 'string' && s.length > 0)))
  const out = new Map<string, string>()
  if (ids.length === 0) return out
  const { data, error } = await sb.from('pos_suppliers').select('id, name').eq('business_id', businessId).in('id', ids)
  if (error) throw new Error('[invoice-dock] pos_suppliers read failed: ' + error.message)
  for (const r of data ?? []) out.set(r.id as string, String(r.name))
  return out
}

/**
 * MB2 P2 — trailing-window unit prices this supplier was paid, per product, from RECEIVED purchase
 * orders (pos_purchase_order_items.unit_cost, dollars). A blank or zero cost is NOT a price and is
 * dropped (GROUNDING-TEETH). Throws on a read error rather than returning an empty history.
 */
export async function loadPriceHistory(
  sb: SupabaseClient,
  businessId: string,
  supplierId: string,
  productIds: string[],
  days = 90,
): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>()
  const ids = Array.from(new Set(productIds.filter(Boolean)))
  if (ids.length === 0) return out
  const since = new Date(Date.now() - days * 86400_000).toISOString()
  const { data: pos, error: poErr } = await allRows(sb.from('pos_purchase_orders')
    .select('id')
    .eq('business_id', businessId).eq('supplier_id', supplierId).eq('status', 'received')
    .gte('received_at', since).order('id'))
  if (poErr) throw new Error('[invoice-dock] PO history read failed: ' + poErr.message)
  const poIds = (pos ?? []).map(p => p.id as string)
  if (poIds.length === 0) return out
  const { data: lines, error: lErr } = await allRowsFor(poIds, some => sb.from('pos_purchase_order_items')
    .select('product_id, unit_cost')
    .in('order_id', some).in('product_id', ids).order('id'))
  if (lErr) throw new Error('[invoice-dock] PO line history read failed: ' + lErr.message)
  for (const l of lines ?? []) {
    const c = Number(l.unit_cost)
    if (!(Number.isFinite(c) && c > 0) || !l.product_id) continue
    const arr = out.get(l.product_id as string) ?? []
    arr.push(c)
    out.set(l.product_id as string, arr)
  }
  return out
}
