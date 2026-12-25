export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zId, zNumeric } from '@/lib/api/validate'
import { todayAEST } from '@/lib/date-au'

// M21 — one waste entry: the product, how many units, what each cost, and why.
// The handler keeps its own 'product_id and units_wasted required'.
// LIVE-REPAIR-3 C6 — waste_log has no `notes` column, so selecting or inserting it failed both
// GET and POST (500). `notes` is still accepted in the body but is NOT stored: the only text
// column, `reason`, is a category ('over_prepped', 'other', …) that the agent groups on, so
// folding free text into it would not be lossless. Storing notes needs a column (PARKED).
const WasteLogBody = z.object({
  product_id: zId.nullish(),
  units_wasted: zNumeric.nullish(),
  cost_per_unit: zNumeric.nullish(),
  reason: z.string().nullish(),
  notes: z.string().nullish(),
}).passthrough()

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)

  const { data: logs, error } = await allRows(supabaseAdmin
    .from('waste_log')
    .select('id,product_id,waste_date,units_wasted,cost_per_unit,total_waste_value,reason,prevented_by_agent,logged_by,created_at')
    .eq('business_id', biz.id)
    .gte('waste_date', thirtyDaysAgo)
    .order('waste_date', { ascending: false }).order('id'))

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // waste_log has no foreign key to pos_products, so the names come from a second read.
  const ids = [...new Set((logs ?? []).map(l => l.product_id).filter(Boolean))]
  const { data: named, error: nameErr } = ids.length
    ? await allRowsFor(ids, some => supabaseAdmin.from('pos_products').select('id,name').eq('business_id', biz.id).in('id', some).order('id'))
    : { data: [], error: null }
  if (nameErr) console.error('[agents/waste/log] product names not read:', nameErr.message)
  const nameOf = new Map((named ?? []).map(p => [p.id as string, p.name as string]))

  // Group by product
  const byProduct: Record<string, { product_id: string; product_name: string; total_waste_value: number; total_units_wasted: number; entries: number }> = {}
  for (const log of logs ?? []) {
    const pid = log.product_id
    const name = nameOf.get(pid) ?? pid
    if (!byProduct[pid]) byProduct[pid] = { product_id: pid, product_name: name, total_waste_value: 0, total_units_wasted: 0, entries: 0 }
    byProduct[pid].total_waste_value += Number(log.total_waste_value ?? 0)
    byProduct[pid].total_units_wasted += Number(log.units_wasted ?? 0)
    byProduct[pid].entries++
  }

  return NextResponse.json({
    logs: (logs ?? []).map(l => ({ ...l, pos_products: nameOf.has(l.product_id) ? { name: nameOf.get(l.product_id) } : null })),
    by_product: Object.values(byProduct).sort((a, b) => b.total_waste_value - a.total_waste_value),
  })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, WasteLogBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  if (!body?.product_id || !body?.units_wasted) {
    return NextResponse.json({ error: 'product_id and units_wasted required' }, { status: 400 })
  }

  const totalWasteValue = Number(body.units_wasted) * Number(body.cost_per_unit ?? 0)

  const { data, error } = await supabaseAdmin
    .from('waste_log')
    .insert({
      business_id: biz.id,
      product_id: body.product_id,
      units_wasted: body.units_wasted,
      cost_per_unit: body.cost_per_unit ?? 0,
      total_waste_value: totalWasteValue,
      reason: body.reason ?? 'other',
      // waste_date is NOT NULL with no default; the waste agent writes the AEST day the same way.
      waste_date: todayAEST(),
      logged_by: 'owner',
    })
    .select()
    .maybeSingle()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, log: data })
}

export const GET = withErrorCapture('agents/waste/log', _GET)
export const POST = withErrorCapture('agents/waste/log', _POST)
