export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { verifyBusinessAccess } from '@/lib/auth/verify-business-access'
import { z } from 'zod'
import { validateBody, zId, zFlag, zJsonObject } from '@/lib/api/validate'

// M21 — a printable document request. `data` is required: the handler reads it unguarded.
// The handler keeps its own 'type and business_id required'.
const GenerateDocumentBody = z.object({
  type: z.string().nullish(),
  data: zJsonObject,
  business_id: zId.nullish(),
  regenerate: zFlag.nullish(),
  style_preferences: z.string().nullish(),
}).passthrough()

const DOC_PROMPTS: Record<string, string> = {
  sales_report: `Create a DAILY SALES REPORT. Modern data-rich design. Must include:
- Date prominently at top
- Hero metrics: total revenue, transactions, average sale
- Revenue by payment method with visual CSS bars
- Top 10 products table with quantity and revenue
- Hourly breakdown table
Style: dark header, white body, green for positive metrics`,

  end_of_day: `Create an END OF DAY REPORT. Clean summary. Must include:
- Business name and date
- Total sales by payment type
- Refunds and voids, net revenue
- Staff who worked
Style: professional, printable, simple two-column layout`,

  purchase_order: `Create a PURCHASE ORDER. Formal business document. Must include:
- PO number and date prominently, "PURCHASE ORDER" header
- From (business) and To (supplier) address blocks
- Items table: description, qty, unit cost, total
- Subtotal, GST (10%), total
- Authorised by signature line
Style: formal, black and white printable, table borders`,

  stock_report: `Create a STOCK REPORT. Data table focused. Must include:
- Report date, summary stats: total SKUs, low stock count, total value
- Low stock alerts section highlighted
- Full stock table: product, current stock, reorder point, value
- Color coding: red out of stock, amber low, green healthy
Style: clean data table, print-optimised`,

  invoice: `Create an INVOICE. Professional business invoice. Must include:
- "INVOICE" header large, invoice number, date, due date
- From business and To customer address blocks
- Line items: description, qty, unit price, total
- Subtotal, GST (10%), total due prominently
- Payment details, thank you note
Style: clean, professional, suitable for sending to customers`,
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, GenerateDocumentBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { type, data, business_id, regenerate, style_preferences } = body
  // TEAM-5 — a pay slip is a legal record. It is never written by a model, nor filled from figures the browser sends: /print/payslip/<run> reads the pay run.
  if (/pay.?slip/i.test(String(type ?? ''))) return NextResponse.json({ error: 'Pay slips are made from the pay run itself. Open them from Staff, Pay.' }, { status: 400 })
  if (!type || !business_id) return NextResponse.json({ error: 'type and business_id required' }, { status: 400 })

  // LIVE-REPAIR-4 A4 — business_id comes from the body, so the caller must own the business or be
  // a member of it (verifyBusinessAccess) before its name/ABN/templates are read or written.
  const { data: biz, error: bizErr } = await supabaseAdmin
    .from('businesses').select('name, abn, industry, city, user_id')
    .eq('id', business_id).maybeSingle()
  if (bizErr) return NextResponse.json({ error: bizErr.message }, { status: 500 })
  if (!biz || biz.user_id !== user.id) {
    const denied = await verifyBusinessAccess(user.id, String(business_id))
    if (denied) return denied
  }
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  // Check for existing business-specific cached template
  if (!regenerate) {
    const { data: existing } = await supabaseAdmin
      .from('document_templates').select('html_template')
      .eq('business_id', business_id).eq('type', type).eq('is_default', true).maybeSingle()
    if (existing?.html_template) {
      return NextResponse.json({ html: existing.html_template, source: 'template' })
    }

    const { data: global } = await supabaseAdmin
      .from('document_templates').select('html_template')
      .eq('is_global', true).eq('type', type).maybeSingle()
    if (global?.html_template) {
      return NextResponse.json({ html: global.html_template, source: 'global_template' })
    }
  }

  // Generate with Claude Sonnet
  const docPrompt = DOC_PROMPTS[type] ?? ('Create a professional ' + type + ' document')
  const dataStr = JSON.stringify(data, null, 2).slice(0, 4000)

  const Anthropic = (await import('@anthropic-ai/sdk')).default
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

  const msg = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4000,
    system: `You are an expert HTML/CSS document designer. Generate beautiful, print-ready HTML documents.
Return ONLY the complete HTML document — no markdown, no explanation.
Use a single <style> block with @media print CSS. Use Google Fonts via <link> tag.
Self-contained — all CSS in <style> tag. No external JS dependencies.
Must look as professional as Xero or MYOB documents.
Use the actual data provided — never use placeholder values.
Brand color: #2D5240 (dark green).`,
    messages: [{
      role: 'user',
      content: docPrompt + '\n\nBusiness: ' + biz.name + (biz.abn ? ' (ABN: ' + biz.abn + ')' : '') +
        '\nIndustry: ' + (biz.industry ?? 'retail') +
        (style_preferences ? '\nStyle: ' + style_preferences : '') +
        '\n\nDATA:\n' + dataStr +
        '\n\nGenerate the complete HTML document now using this exact data.',
    }],
  })

  let html = msg.content[0].type === 'text' ? msg.content[0].text.trim() : ''
  html = html.replace(/^```(?:html)?\s*/i, '').replace(/\s*```\s*$/i, '').trim()

  if (!html.includes('<html') && !html.includes('<!DOCTYPE')) {
    return NextResponse.json({ error: 'Generation failed' }, { status: 500 })
  }

  // BROKEN-WRITES-1 — a "cache" write stood here. It was refused every time (no unique index for its
  // conflict target) and that was lucky: `html` is a FINISHED document with this customer's name and
  // figures in it, and the read above would have handed it back for the next customer's invoice. Not
  // saved until a template without data in it exists.

  return NextResponse.json({ html, source: 'generated' })
}

export const POST = withErrorCapture('documents/generate', _POST)
