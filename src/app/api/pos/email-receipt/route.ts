export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { resolveTimezone } from '@/lib/date-au'
import { buildInvoice, esc, mark, savedLines, TAXABLE_NOTE } from '@/lib/pos/invoice'
import { emailLogo, senderName } from '@/lib/brand/brand'
import { readSeller } from '@/lib/pos/seller'
import { tenderLabel, tenderOf } from '@/lib/pos/tenders'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'
import { getBid } from '@/lib/auth/get-bid'

// M21 — which sale to email, and to whom. The handler keeps its own 'required' message.
const EmailReceiptBody = z.object({
  sale_id: zId.nullish(),
  email: z.string().nullish(),
  business_id: zId.nullish(),
}).passthrough()

async function _POST(req: Request) {
  try {
    const supabase = createServerSupabaseClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const parsed = await validateBody(req, EmailReceiptBody)
    if ('error' in parsed) return parsed.error
    const { sale_id, email } = parsed.data
    // LIVE-REPAIR-5 B1 — the POS terminal posts {sale_id, email} only. When business_id is absent,
    // resolve it from the signed-in session (canonical getBid); the ownership check and the
    // sale.business_id match below still apply, so a sale from another business stays 404/403.
    const business_id = parsed.data.business_id || (await getBid(supabase, user.id))
    if (!sale_id || !email || !business_id) return NextResponse.json({ error: 'sale_id, email, business_id required' }, { status: 400 })

    const { data: biz } = await supabase.from('businesses')
      .select('id,name,timezone').eq('id', business_id).eq('user_id', user.id).maybeSingle()
    if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { data: sale } = await supabase.from('pos_sales')
      .select('*, pos_customers(name,email), pos_sale_items(product_name,quantity,unit_price,line_total,discount_percent,tax_rate)')
      .eq('id', sale_id).eq('business_id', business_id).maybeSingle()
    if (!sale) return NextResponse.json({ error: 'Sale not found' }, { status: 404 })

    const customer = (sale.pos_customers as any)
    const seller = await readSeller(supabase, String(business_id))
    if (!seller) return NextResponse.json({ error: 'The business details could not be read. Try again.' }, { status: 500 })
    const inv = buildInvoice({ seller, sale, lines: savedLines(sale.pos_sale_items as never), buyer: customer?.name })
    const receiptNum = sale.sale_number ?? sale.id.slice(-8).toUpperCase()
    const saleDate = new Date(sale.created_at).toLocaleString('en-AU', { timeZone: resolveTimezone(null, biz.timezone), dateStyle: 'medium', timeStyle: 'short' })
    const total = (sale.total_amount ?? 0).toFixed(2)
    const tax = inv.gst.toFixed(2)
    const note = (label: string, value: string) => `<div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span style="font-size:13px;color:#666;">${label}</span><span style="font-size:13px;color:#666;">${value}</span></div>`

    const itemRows = inv.lines.map(i => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">${i.qty}× ${esc(i.name)}${mark(inv, i)}${i.qty > 1 ? ` <span style="color:#888;font-size:12px;">at A$${i.unit.toFixed(2)}</span>` : ''}</td>
        <td style="padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;text-align:right;">A$${i.total.toFixed(2)}</td>
      </tr>`).join('')

    const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Receipt ${receiptNum}</title></head>
<body style="font-family:'Helvetica Neue',Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1a1a1a;">
  <div style="text-align:center;margin-bottom:24px;">
    ${emailLogo(seller.logo)}
    <h1 style="font-size:20px;font-weight:700;margin:0;">${esc(seller.name || biz.name)}</h1>
    ${inv.abn ? `<p style="color:#666;margin:4px 0;font-size:13px;">ABN ${esc(inv.abn)}</p>` : ''}
    ${seller.address ? `<p style="color:#666;margin:4px 0;font-size:13px;">${esc(seller.address)}</p>` : ''}
    <p style="font-size:15px;font-weight:700;margin:10px 0 0;">${inv.title}</p>
    <p style="color:#666;margin:4px 0;font-size:13px;">${saleDate}</p>
    <p style="color:#8B5CF6;font-size:12px;font-family:monospace;">Receipt #${receiptNum}</p>
  </div>
  ${inv.buyer ? `<p style="font-size:14px;margin-bottom:16px;">Sold to: <strong>${esc(inv.buyer)}</strong></p>` : ''}
  <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">${itemRows}</table>
  <div style="border-top:2px solid #1a1a1a;padding-top:12px;">
    ${inv.discount ? note('Discount', '-A$' + inv.discount.toFixed(2)) : ''}
    ${inv.gstLabel ? note(inv.gstLabel, 'A$' + tax) : ''}
    <div style="display:flex;justify-content:space-between;">
      <span style="font-size:16px;font-weight:700;">Total</span>
      <span style="font-size:16px;font-weight:700;">A$${total}</span>
    </div>
    ${inv.tip > 0 ? note('Tip', 'A$' + inv.tip.toFixed(2)) + note('Paid', 'A$' + (inv.total + inv.tip).toFixed(2)) : ''}
    <p style="font-size:13px;color:#666;margin-top:8px;">Paid by ${esc(tenderLabel(tenderOf(sale)))}</p>
    ${inv.mixed ? `<p style="font-size:12px;color:#666;">${TAXABLE_NOTE}</p>` : ''}
  </div>
  <p style="text-align:center;font-size:11px;color:#999;margin-top:24px;">Thank you for shopping at ${esc(biz.name)}</p>
</body>
</html>`

    const resendKey = process.env.RESEND_API_KEY
    if (!resendKey) return NextResponse.json({ error: 'Email not configured' }, { status: 503 })

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `${senderName(biz.name, 'Your receipt')} <aria@${process.env.RESEND_FROM_DOMAIN ?? 'resend.dev'}>`,
        to: email,
        subject: `Your receipt from ${biz.name} — #${receiptNum}`,
        html,
      }),
    })

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText)
      return NextResponse.json({ error: `Email failed: ${errText}` }, { status: 502 })
    }

    // Log action
    const { error: logErr } = await supabase.from('pos_action_log').insert({
      business_id,
      action_type: 'email_receipt',
      description: `Receipt #${receiptNum} emailed to ${email}`,
      sale_id,
      performed_by: user.email,
    })
    if (logErr) console.error('[email-receipt] sent, but not in the action log:', logErr.message)

    return NextResponse.json({ ok: true })
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Server error' }, { status: 500 })
  }
}

export const POST = withErrorCapture('pos/email-receipt', _POST)
