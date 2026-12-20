/**
 * PARITY-10 P1 — THE GST-ON-SALES TOTALS, ONE IMPLEMENTATION.
 *
 * Moved, not rewritten, out of `src/app/api/pos/bas-export/route.ts` (its GET handler's loop), so the
 * BAS-prep skill and the export screen compute G1 / 1A / G3 the same way. The route now calls this
 * and returns the same JSON it always did (asserted by sales-totals.test.ts against the old shape).
 *
 * INTEL-COMPUTE-3 (kept): a sale with no stored tax_breakdown is counted as standard GST but tracked
 * separately as "no breakdown", so the figure is never silently treated as verified.
 *
 * NOT HERE, ON PURPOSE: 1B (GST credits on purchases). It needs the business's bills, and the one
 * place that guesses it today (bas-agent.ts) takes supplier_invoices.total × 1/11 as if every bill
 * were fully taxable. The skill reports 1B as unknown rather than repeat that guess.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'

export interface BasSaleRow {
  id?: string
  total_amount: number | string | null
  subtotal?: number | string | null
  tax_amount?: number | string | null
  tax_breakdown?: unknown
}

export interface BasSalesTotals {
  sales_count: number
  total_sales: number
  total_gst_collected: number
  total_wet_collected: number
  total_lct_collected: number
  total_other_tax: number
  gst_free_sales: number
  bas_g1: number
  bas_1a: number
  bas_g3: number
  no_breakdown_sales_count: number
  no_breakdown_sales_value: number
}

export function summariseBasSales(sales: readonly BasSaleRow[]): BasSalesTotals {
  let totalSales = 0
  let totalGst = 0
  let totalWet = 0
  let totalLct = 0
  let totalOther = 0
  let gstFreeSales = 0
  let noBreakdownCount = 0
  let noBreakdownValue = 0

  for (const s of sales) {
    totalSales += Number(s.total_amount) || 0
    const breakdown = (Array.isArray(s.tax_breakdown) ? s.tax_breakdown : []) as Array<{ code?: string; tax_amount?: number; taxable_amount?: number }>
    if (breakdown.length === 0) {
      noBreakdownCount++
      noBreakdownValue += Number(s.tax_amount) || 0
      totalGst += Number(s.tax_amount) || 0
      continue
    }
    let lineHadGst = false
    let saleFreeTaxable = 0
    for (const b of breakdown) {
      const amount = Number(b.tax_amount) || 0
      if (b.code === 'GST') { totalGst += amount; lineHadGst = true }
      else if (b.code === 'WET') totalWet += amount
      else if (b.code === 'LCT') totalLct += amount
      else if (b.code === 'GST_FREE' || b.code === 'EXPORT' || b.code === 'INPUT_TAXED') { const ta = Number(b.taxable_amount) || 0; gstFreeSales += ta; saleFreeTaxable += ta }
      else totalOther += amount
    }
    // BAS-G3-FIX-1 — an all-GST-free sale was counted twice (its lines' taxable_amount above, then its
    // subtotal here), so $50 read as $100 in G3. The subtotal is now only the fallback for a breakdown
    // that carries no taxable_amount at all.
    if (!lineHadGst && saleFreeTaxable === 0 && breakdown.every(b => b.code === 'GST_FREE' || b.code === 'EXPORT' || b.code === 'INPUT_TAXED')) {
      gstFreeSales += Number(s.subtotal) || 0
    }
  }

  return {
    sales_count: sales.length,
    total_sales: +totalSales.toFixed(2),
    total_gst_collected: +totalGst.toFixed(2),
    total_wet_collected: +totalWet.toFixed(2),
    total_lct_collected: +totalLct.toFixed(2),
    total_other_tax: +totalOther.toFixed(2),
    gst_free_sales: +gstFreeSales.toFixed(2),
    bas_g1: +totalSales.toFixed(2),
    bas_1a: +(totalGst + totalWet + totalLct + totalOther).toFixed(2),
    bas_g3: +gstFreeSales.toFixed(2),
    no_breakdown_sales_count: noBreakdownCount,
    no_breakdown_sales_value: +noBreakdownValue.toFixed(2),
  }
}

const PAGE = 1000
const MAX_PAGES = 200

/**
 * Every completed sale in [startIso, endIso], PAGED — PostgREST returns at most 1,000 rows per request
 * with no error (FIX-ROSTER-TZ P2), and a quarter of a busy café is well past that.
 */
export async function readCompletedSalesForBas(businessId: string, startIso: string, endIso: string): Promise<BasSaleRow[]> {
  const out: BasSaleRow[] = []
  let lastId: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    let q = supabaseAdmin.from('pos_sales')
      .select('id, total_amount, subtotal, tax_amount, tax_breakdown')
      .eq('business_id', businessId)
      .eq('status', 'completed')
      .gte('created_at', startIso)
      .lte('created_at', endIso)
    if (lastId !== null) q = q.gt('id', lastId)
    const { data, error } = await q.order('id', { ascending: true }).limit(PAGE)
    if (error) throw new Error('pos_sales read for BAS failed: ' + error.message)
    const rows = (data ?? []) as BasSaleRow[]
    out.push(...rows)
    if (rows.length < PAGE) return out
    lastId = String(rows[rows.length - 1].id)
  }
  throw new Error('more than ' + PAGE * MAX_PAGES + ' completed sales in the BAS window — not summed partially')
}
