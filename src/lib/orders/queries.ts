import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import { applyPackSizeChange, type ProductUnitInfo } from '@/lib/inventory/uom'
import { caseSize, keepOnLine, type OrderLineFigures } from './case-lines'
import type { PurchaseOrder, PurchaseOrderLine, ReorderSchedule, MarketPriceResult } from './types'

type SB = ReturnType<typeof import('@/lib/supabase-server').createServerSupabaseClient>

// LIVE-REPAIR-5 A3 — these helpers used to spread a whole request body into the write, so a
// request could rewrite id, business_id, created_at or (for a line) move it onto another order.
// Each list is the table's live columns (information_schema, 18 Dec 2026) minus id, business_id,
// created_at, updated_at (set here) and, for lines, order_id (set by the route from the URL).
export const PURCHASE_ORDER_WRITABLE = [
  'supplier_id', 'order_number', 'status', 'subtotal', 'tax_amount', 'total', 'notes',
  'expected_date', 'created_by', 'source', 'received_at', 'received_by', 'receive_notes',
] as const
export const PURCHASE_ORDER_LINE_WRITABLE = [
  'product_id', 'product_name', 'product_sku', 'supplier_id', 'supplier_name', 'quantity_cases',
  'quantity_items', 'unit', 'last_purchase_price', 'suggested_price', 'open_market_low',
  'open_market_high', 'open_market_source', 'confirmed_price', 'line_total', 'notes', 'sort_order',
  'quantity', 'unit_cost', 'total_cost', 'sku', 'barcode',
] as const
export const REORDER_SCHEDULE_WRITABLE = [
  'enabled', 'day_of_week', 'hour_utc', 'lookback_days', 'min_stock_threshold_days',
  'notify_email', 'last_run_at', 'last_order_id',
] as const

export function pickWritable(src: unknown, fields: readonly string[]): Record<string, unknown> {
  const raw = (src && typeof src === 'object' ? src : {}) as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const k of fields) if (k in raw) out[k] = raw[k]
  return out
}

export async function getPurchaseOrders(
  supabase: SB, businessId: string, status?: string
): Promise<PurchaseOrder[]> {
  let q = supabase
    .from('pos_purchase_orders')
    .select('*')
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
  if (status) q = q.eq('status', status)
  const { data, error } = await allRows(q.order('id'))
  if ((error as { code?: string } | null)?.code === '42P01') return [] // table not yet migrated
  return (data ?? []) as PurchaseOrder[]
}

export async function getPurchaseOrder(supabase: SB, id: string, businessId: string): Promise<PurchaseOrder | null> {
  const { data: order, error: oErr } = await supabase
    .from('pos_purchase_orders')
    .select('*')
    .eq('id', id)
    .eq('business_id', businessId)
    .maybeSingle()
  if (oErr?.code === '42P01' || !order) return null

  const { data: lines } = await supabase
    .from('pos_purchase_order_lines')
    .select('*')
    .eq('order_id', id)
    .order('sort_order')

  // M116 — with how many are in a case of each, so the page can say what an order in cases comes to.
  const ids = [...new Set((lines ?? []).map(l => l.product_id as string | null).filter((x): x is string => !!x))]
  const { data: prods, error: pErr } = ids.length ? await allRowsFor(ids, some => supabase.from('pos_products').select('id, unit, purchase_uom, purchase_uom_qty').eq('business_id', businessId).in('id', some).order('id')) : { data: [], error: null }
  if (pErr) console.error('[orders] case sizes not read:', pErr.message)
  const size = new Map((prods ?? []).map(p => [p.id as string, caseSize(p)]))
  return { ...(order as PurchaseOrder), lines: (lines ?? []).map(l => ({ ...l, case_size: size.get(l.product_id as string) ?? null })) as PurchaseOrderLine[] }
}

export async function createPurchaseOrder(
  supabase: SB, businessId: string, source: string, createdBy: string
): Promise<PurchaseOrder | null> {
  const { data: numData } = noted(await supabase.rpc('generate_po_number', { p_business_id: businessId }), 'generate_po_number rpc')
  const orderNumber = numData ?? `PO-${Date.now()}`

  const { data, error } = await supabase
    .from('pos_purchase_orders')
    .insert({ business_id: businessId, order_number: orderNumber, status: 'draft', source, created_by: createdBy })
    .select()
    .single()
  if (error) return null
  return data as PurchaseOrder
}

export async function updatePurchaseOrder(
  supabase: SB, id: string, businessId: string, patch: Partial<PurchaseOrder>
): Promise<PurchaseOrder | null> {
  const { data, error } = await supabase
    .from('pos_purchase_orders')
    // LIVE-REPAIR-5 A3 — pos_purchase_orders has NO updated_at column (live, 18 Dec 2026); writing
    // it made every update fail with "column not found", so it is no longer sent.
    .update(pickWritable(patch, PURCHASE_ORDER_WRITABLE))
    .eq('id', id).eq('business_id', businessId)
    .select().single()
  if (error) return null
  return data as PurchaseOrder
}

export async function deletePurchaseOrder(supabase: SB, id: string, businessId: string): Promise<boolean> {
  const { data: order } = await supabase
    .from('pos_purchase_orders').select('status').eq('id', id).eq('business_id', businessId).maybeSingle()
  if (!order || order.status !== 'draft') return false
  const { error } = await supabase.from('pos_purchase_orders').delete().eq('id', id).eq('business_id', businessId)
  return !error
}

/**
 * M116 — the line in single units, worked out once and kept on it (lib/orders/case-lines.ts). `told` is a case size the
 * person has just typed: it is recorded on the product when the product has none, so nobody is asked again.
 */
export async function inUnits(supabase: SB, businessId: string, line: Record<string, unknown>, told?: unknown): Promise<Record<string, unknown>> {
  const figures = line as OrderLineFigures & { product_id?: string | null }
  if (!figures.product_id) return line
  const { data: prod, error } = await supabase.from('pos_products').select('id, name, unit, purchase_uom, purchase_uom_qty').eq('id', figures.product_id).eq('business_id', businessId).maybeSingle()
  if (error) { console.error('[orders] case size not read:', error.message); return line }
  let size = caseSize(prod as ProductUnitInfo | null)
  if (prod && !size && Number.isInteger(Number(told)) && Number(told) > 0) {
    size = Number(told)
    const change = applyPackSizeChange('case', size)
    if (change.ok) noted(await supabase.from('pos_products').update(change.patch).eq('id', figures.product_id).eq('business_id', businessId), 'the case size')
  }
  return { ...line, ...keepOnLine(figures, size) }
}

export async function addOrderLine(
  supabase: SB, orderId: string, businessId: string, line: Partial<PurchaseOrderLine>
): Promise<PurchaseOrderLine | null> {
  const row = await inUnits(supabase, businessId, { unit: 'case', ...pickWritable(line, PURCHASE_ORDER_LINE_WRITABLE) }, (line as { case_size?: unknown }).case_size)
  const { data, error } = await supabase
    .from('pos_purchase_order_lines')
    .insert({ ...row, order_id: orderId, business_id: businessId })
    .select().single()
  if (error) {
    console.error('[addOrderLine] insert failed:', error.message)
    return null
  }
  return data as PurchaseOrderLine
}

export async function updateOrderLine(
  supabase: SB, id: string, businessId: string, patch: Partial<PurchaseOrderLine>
): Promise<PurchaseOrderLine | null> {
  const { data, error } = await supabase
    .from('pos_purchase_order_lines')
    .update({ ...pickWritable(patch, PURCHASE_ORDER_LINE_WRITABLE), updated_at: new Date().toISOString() })
    .eq('id', id).eq('business_id', businessId)
    .select().single()
  if (error) return null
  return data as PurchaseOrderLine
}

export async function removeOrderLine(supabase: SB, id: string, businessId: string): Promise<boolean> {
  const { error } = await supabase
    .from('pos_purchase_order_lines').delete().eq('id', id).eq('business_id', businessId)
  return !error
}

export async function getReorderSchedule(supabase: SB, businessId: string): Promise<ReorderSchedule | null> {
  const { data, error } = await supabase
    .from('pos_reorder_schedules').select('*').eq('business_id', businessId).maybeSingle()
  if (error?.code === '42P01') return null
  return data as ReorderSchedule | null
}

export async function upsertReorderSchedule(
  supabase: SB, businessId: string, schedule: Partial<ReorderSchedule>
): Promise<ReorderSchedule | null> {
  const { data, error } = await supabase
    .from('pos_reorder_schedules')
    .upsert({ ...pickWritable(schedule, REORDER_SCHEDULE_WRITABLE), business_id: businessId, updated_at: new Date().toISOString() }, { onConflict: 'business_id' })
    .select().single()
  if (error) return null
  return data as ReorderSchedule
}

export async function getMarketPrices(supabase: SB, productId: string): Promise<MarketPriceResult[]> {
  const { data } = await supabase
    .from('pos_market_price_cache')
    .select('source_name,source_url,shelf_price,fetched_at')
    .eq('product_id', productId)
    .gt('expires_at', new Date().toISOString())
  return (data ?? []).map(r => ({ ...r, is_cached: true })) as MarketPriceResult[]
}

export async function getPurchaseHistory(
  supabase: SB, productId: string, businessId: string, limit = 5
): Promise<{ price: number; created_at: string; order_number: string }[]> {
  const { data } = await supabase
    .from('pos_purchase_order_lines')
    .select('confirmed_price,created_at,pos_purchase_orders!inner(order_number)')
    .eq('product_id', productId)
    .eq('business_id', businessId)
    .not('confirmed_price', 'is', null)
    .order('created_at', { ascending: false })
    .limit(limit)
  return (data ?? []).map((r: any) => ({
    price: r.confirmed_price,
    created_at: r.created_at,
    order_number: r.pos_purchase_orders?.order_number ?? '',
  }))
}
