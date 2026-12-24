export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { allRows, orStop } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zNumeric, zJsonObject, validateQuery } from '@/lib/api/validate'
import { summariseBasSales } from '@/lib/bas/sales-totals'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ ends_at: z.string().optional(), starts_at: z.string().optional() }).passthrough()

// M21 — a saved BAS run: the period and its computed totals. The handler keeps its own messages.
const BasExportBody = z.object({
  period_starts_at: z.string().nullish(),
  period_ends_at: z.string().nullish(),
  total_sales: zNumeric.nullish(),
  total_gst_collected: zNumeric.nullish(),
  total_wet_collected: zNumeric.nullish(),
  total_lct_collected: zNumeric.nullish(),
  total_other_tax: zNumeric.nullish(),
  gst_free_sales: zNumeric.nullish(),
  export_format: z.string().nullish(),
  breakdown_jsonb: zJsonObject.nullish(),
}).passthrough()

async function _GET(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const startsAt = searchParams.get('starts_at')
  const endsAt = searchParams.get('ends_at')
  if (!startsAt || !endsAt) return NextResponse.json({ error: 'starts_at + ends_at required' }, { status: 400 })

  const { data: sales } = await orStop(allRows(supabase.from('pos_sales')
    .select('id, total_amount, subtotal, tax_amount, tax_breakdown, created_at, status')
    .eq('business_id', bid)
    .eq('status', 'completed')
    .gte('created_at', startsAt)
    .lte('created_at', endsAt).order('id')))

  // PARITY-10 P1 — the totals loop moved to src/lib/bas/sales-totals.ts (one implementation, shared
  // with the BAS-prep skill). Same fields, same rounding, same no-breakdown disclosure (INTEL-COMPUTE-3).
  return NextResponse.json({
    period: { starts_at: startsAt, ends_at: endsAt },
    ...summariseBasSales(sales ?? []),
  })
}

async function _POST(req: Request, _context: unknown, { supabase, userId, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, BasExportBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  if (!body.period_starts_at || !body.period_ends_at) return NextResponse.json({ error: 'period_starts_at + period_ends_at required' }, { status: 400 })
  const { data, error } = await supabase.from('pos_bas_exports').insert({
    business_id: bid,
    period_starts_at: body.period_starts_at,
    period_ends_at: body.period_ends_at,
    total_sales: Number(body.total_sales) || 0,
    total_gst_collected: Number(body.total_gst_collected) || 0,
    total_wet_collected: Number(body.total_wet_collected) || 0,
    total_lct_collected: Number(body.total_lct_collected) || 0,
    total_other_tax: Number(body.total_other_tax) || 0,
    gst_free_sales: Number(body.gst_free_sales) || 0,
    export_format: body.export_format ?? 'csv',
    breakdown_jsonb: body.breakdown_jsonb ?? {},
    generated_by: userId,
  }).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ export: data })
}

export const GET = withBusinessContext('pos/bas-export', _GET)
export const POST = withBusinessContext('pos/bas-export', _POST)
