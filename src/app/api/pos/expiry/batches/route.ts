export const dynamic = 'force-dynamic'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

export async function GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ batches: [] })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const bid = searchParams.get('business_id')
  if (!bid) return NextResponse.json({ batches: [] })

  // Ownership check
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', bid).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ batches: [] })

  // Get batches expiring in next 90 days (or already expired in last 7)
  const cutoff = new Date(Date.now() - 7 * 86400000).toISOString().split('T')[0]
  const future = new Date(Date.now() + 90 * 86400000).toISOString().split('T')[0]

  const { data: batches } = await allRows(supabase
    .from('pos_product_batches')
    .select('id, product_id, expiry_date, quantity_remaining, batch_ref')
    .eq('business_id', bid)
    .eq('expiry_tracked', true)
    .gt('quantity_remaining', 0)
    .gte('expiry_date', cutoff)
    .lte('expiry_date', future)
    .order('expiry_date', { ascending: true }).order('id'))

  if (!batches?.length) return NextResponse.json({ batches: [] })

  // Fetch product names
  const productIds = [...new Set(batches.map(b => b.product_id))]
  const { data: products } = await allRowsFor(productIds, some => supabase
    .from('pos_products')
    .select('id, name')
    .in('id', some).order('id'))

  const productMap = Object.fromEntries((products ?? []).map(p => [p.id, p.name]))

  return NextResponse.json({
    batches: batches.map(b => ({ ...b, product_name: productMap[b.product_id] ?? null }))
  })
}
