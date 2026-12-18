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
