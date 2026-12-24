export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'
import { sumSaleGst } from '@/lib/pos/sales-stats'
import { REPORTABLE_STATUSES } from '@/lib/pos/revenue'

// M21 — preparing a Xero sync preview for one day; an empty body means today.
const XeroPrepareBody = z.object({
  date: z.string().nullish(),
}).passthrough()

interface JournalLine {
  description: string
  amount: number
  account_code: string
  type: 'debit' | 'credit'
}

interface PreviewPayload {
  sales_count: number
  total_revenue: number
  total_tax: number
  total_ex_gst: number
  by_method: Record<string, number>
  journal_lines: JournalLine[]
}

async function _POST(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const parsed = await validateOptionalBody(req, XeroPrepareBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const syncDate = body.date ?? new Date().toISOString().split('T')[0]

  if (!/^\d{4}-\d{2}-\d{2}$/.test(syncDate)) {
    return NextResponse.json({ error: 'date must be YYYY-MM-DD' }, { status: 400 })
  }

  // Return existing pending preview if already prepared today
  const { data: existing } = await supabaseAdmin
    .from('xero_sync_previews')
    .select('*')
    .eq('business_id', bid)
    .eq('date', syncDate)
    .eq('status', 'pending')
    .maybeSingle()

  if (existing) return NextResponse.json({ preview: existing, cached: true })

  // Fetch day's sales
  const dayStart = syncDate + 'T00:00:00.000Z'
  const dayEnd   = syncDate + 'T23:59:59.999Z'

  const { data: sales } = await allRows(supabaseAdmin
    .from('pos_sales')
    .select('id, total_amount, tax_amount, tax_total, subtotal, payment_method, status')
    .eq('business_id', bid)
    // FIX-ROUND-6 P1 (RULE 6) — revenue rail: completed + refunded rows, so refunds still net out; held carts, open tabs and part-paid splits no longer count — daily receipts journal (refund rows net, as before).
    .in('status', REPORTABLE_STATUSES)
    .gte('created_at', dayStart)
    .lte('created_at', dayEnd).order('id'))

  if (!sales?.length) {
    return NextResponse.json({ preview: null, message: 'No sales for ' + syncDate })
  }

  const totalRevenue = sales.reduce((s, x) => s + Number(x.total_amount ?? 0), 0)
  // SUBSTRATE-1 FIX A — GST from the column the BAS export reads (tax_amount; tax_total is never
  // written). A sale whose GST is unknown is refused, never previewed as a $0 GST line.
  const gst = sumSaleGst(sales)
  if (gst.unknown.length > 0) {
    return NextResponse.json({
      error: `GST is not recorded on ${gst.unknown.length} of ${sales.length} sales for ${syncDate} — no Xero preview built with a $0 GST figure.`,
      unknown_gst_sale_ids: gst.unknown.slice(0, 50),
    }, { status: 422 })
  }
  const totalTax     = gst.total
  const totalEx      = +(totalRevenue - totalTax).toFixed(2)
  const byMethod: Record<string, number> = {}
  for (const s of sales) {
    const m = String(s.payment_method ?? 'other')
    byMethod[m] = +((byMethod[m] ?? 0) + Number(s.total_amount ?? 0)).toFixed(2)
  }

  const journalLines: JournalLine[] = [
    // Debit: cash / card clearing accounts
    ...Object.entries(byMethod).map(([method, amount]) => ({
      description: method.toUpperCase() + ' receipts — ' + syncDate,
      amount: +amount.toFixed(2),
      account_code: method === 'cash' ? '090' : '091',
      type: 'debit' as const,
    })),
    // Credit: sales revenue (ex GST)
    {
      description: 'Daily sales revenue — ' + syncDate + ' (' + sales.length + ' transactions)',
      amount: +totalEx.toFixed(2),
      account_code: '200',
      type: 'credit' as const,
    },
    // Credit: GST collected
    ...(totalTax > 0 ? [{
      description: 'GST collected — ' + syncDate,
      amount: +totalTax.toFixed(2),
      account_code: '820',
      type: 'credit' as const,
    }] : []),
  ]

  const payload: PreviewPayload = {
    sales_count: sales.length,
    total_revenue: +totalRevenue.toFixed(2),
    total_tax: +totalTax.toFixed(2),
    total_ex_gst: totalEx,
    by_method: byMethod,
    journal_lines: journalLines,
  }

  const { data: preview, error: insertErr } = await supabaseAdmin
    .from('xero_sync_previews')
    .insert({ business_id: bid, date: syncDate, status: 'pending', payload })
    .select()
    .single()

  if (insertErr) return NextResponse.json({ error: insertErr.message }, { status: 500 })

  return NextResponse.json({ preview }, { status: 201 })
}

export const POST = withBusinessContext('pos/xero-sync/prepare', _POST)
