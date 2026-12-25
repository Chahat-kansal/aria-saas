export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRowsFor } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { businessToday, toAESTEnd, toAESTStart } from '@/lib/date-au'
import { tipReport, type TippedSale } from '@/lib/pos/tips'

/** POS-2 — tips by the person who served, on the shop's own days. Tips are never part of revenue. */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
async function _GET(req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const q = validateQuery(req, z.object({ from: day, to: day }).passthrough())
  if ('error' in q) return q.error
  const biz = await supabase.from('businesses').select('timezone').eq('id', businessId).maybeSingle()
  if (biz.error) return NextResponse.json({ error: biz.error.message }, { status: 500 })
  const tz = biz.data?.timezone ?? null, today = businessToday(tz), to = q.params.get('to') ?? today, from = q.params.get('from') ?? to
  if (from > to) return NextResponse.json({ error: 'The first day is after the last day.' }, { status: 400 })
  const sales: TippedSale[] = []
  for (let at = 0; ; at += 1000) {
    const { data, error } = await supabase.from('pos_sales').select('id, served_by, payment_method, tip_total, total_amount, created_at').eq('business_id', businessId).eq('status', 'completed').gt('tip_total', 0)
      .gte('created_at', toAESTStart(from, tz)).lte('created_at', toAESTEnd(to, tz)).order('id').range(at, at + 999)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    sales.push(...((data ?? []) as TippedSale[]))
    if ((data ?? []).length < 1000) break
  }
  const cash = new Map<string, number>(), mixed = sales.filter(s => s.payment_method === 'split').map(s => s.id)
  for (let i = 0; i < mixed.length; i += 100) {
    const { data, error } = await allRowsFor(mixed.slice(i, i + 100), some => supabase.from('pos_sale_payments').select('sale_id, tip_amount').eq('method', 'cash').in('sale_id', some).order('id'))
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    for (const p of (data ?? []) as Array<{ sale_id: string; tip_amount: number | null }>) cash.set(p.sale_id, (cash.get(p.sale_id) ?? 0) + (Number(p.tip_amount) || 0))
  }
  return NextResponse.json({ from, to, today, ...tipReport(sales, cash) })
}
export const GET = withBusinessContext('pos/reports/tips', _GET)
