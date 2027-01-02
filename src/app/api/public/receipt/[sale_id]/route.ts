export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { BUYER_FROM, buildInvoice, savedLines, TAXABLE_NOTE } from '@/lib/pos/invoice'
import { readSeller } from '@/lib/pos/seller'
import { limit } from '@/lib/rate-limit'

export async function GET(req: Request, { params }: { params: { sale_id: string } }) {
  const ip = (req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim()
  const rl = await limit('receipt:ip:' + ip, { requests: 20, window: '1 m', whenDown: 'refuse' })
  if (!rl.ok) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } },
    )
  }

  const { sale_id } = params
  // A cut-off link made the database refuse the query; it is simply not a receipt.
  if (sale_id && !/^[0-9a-f-]{36}$/i.test(sale_id)) return NextResponse.json({ error: 'Receipt not found' }, { status: 404 })
  if (!sale_id) return NextResponse.json({ error: 'sale_id required' }, { status: 400 })

  // SECURITY-P1 (C-01) — this route had zero auth: any valid sale UUID returned full sale detail,
  // all payments, and business contact info. receipt_token is a random per-sale secret (migration
  // 20260714000001) that must accompany the sale_id — a bare UUID is no longer sufficient.
  const token = new URL(req.url).searchParams.get('t')

  // PII policy: name only (no email/phone). Voided sales are excluded.
  const { data: sale } = await supabaseAdmin
    .from('pos_sales')
    .select('id, sale_number, total_amount, tax_amount, discount_amount, tip_total, payment_method, status, created_at, business_id, receipt_token, customer_name, pos_customers(name)')
    .eq('id', sale_id)
    // revenue-rail: not-revenue — one receipt by id: a refund receipt is a real receipt
    .neq('status', 'voided')
    .maybeSingle()

  if (!sale || !token || token !== sale.receipt_token) {
    return NextResponse.json({ error: 'Receipt not found' }, { status: 404 })
  }

  const bid = sale.business_id as string

  const [itemsRes, paymentsRes, bizRes] = await Promise.all([
    supabaseAdmin
      .from('pos_sale_items')
      .select('product_name, quantity, unit_price, discount_percent, line_total, modifiers, tax_rate')
      .eq('sale_id', sale_id),
    supabaseAdmin
      .from('pos_sale_payments')
      .select('method, amount_cents, reference')
      .eq('sale_id', sale_id),
    // Business contact info for the receipt header — scoped by the sale's own business_id.
    supabaseAdmin
      .from('businesses')
      .select('name, abn, phone, email, address, timezone, gst_registered, logo_url')
      .eq('id', bid)
      .maybeSingle(),
  ])

  if (itemsRes.error) {
    console.error('[public/receipt] items read failed:', itemsRes.error.message)
    return NextResponse.json({ error: 'The receipt could not be loaded. Please try again.' }, { status: 500 })
  }

  // Strip PII to first name only — email and phone are never returned.
  const rawName = (sale.pos_customers as { name?: string | null } | null)?.name ?? null
  const firstName = rawName ? rawName.split(' ')[0] : null

  const seller = await readSeller(supabaseAdmin, bid)
  const invoice = seller ? buildInvoice({ seller, sale, lines: savedLines(itemsRes.data as never), buyer: rawName }) : null

  return NextResponse.json({
    // POS-1 — the title, ABN, taxable marks. The buyer is named in full only where the law needs it ($1,000 or more).
    invoice: invoice ? { title: invoice.title, abn: invoice.abn, gst: invoice.gst, gst_label: invoice.gstLabel, mixed: invoice.mixed, taxable: invoice.lines.map(l => l.taxable), note: TAXABLE_NOTE, buyer: invoice.total >= BUYER_FROM ? invoice.buyer : null } : null,
    sale: {
      id: sale.id,
      sale_number: sale.sale_number,
      total_amount: sale.total_amount,
      tip: Number(sale.tip_total) || 0,
      tax_amount: sale.tax_amount,
      discount_amount: sale.discount_amount,
      payment_method: sale.payment_method,
      status: sale.status,
      created_at: sale.created_at,
      customer: firstName ? { name: firstName } : null,
    },
    items: itemsRes.data ?? [],
    payments: (paymentsRes.data ?? []).map((p: { method?: string | null; amount_cents?: number | null; reference?: string | null }) => ({
      payment_method: p.method,
      amount: (p.amount_cents ?? 0) / 100,
      reference: p.reference,
    })),
    business: bizRes.data,
  })
}