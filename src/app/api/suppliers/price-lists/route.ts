export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { validateBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// M21 — a supplier price list to parse: business, supplier, raw content. The handler keeps its own messages.
const PriceListBody = z.object({
  business_id: z.string().nullish(),
  supplier_name: z.string().nullish(),
  supplier_type: z.string().nullish(),
  content: z.string().nullish(),
  file_name: z.string().nullish(),
}).passthrough()

// M21 — the price list to deactivate (no in-repo caller, so the id is left wide).
const DeletePriceListBody = z.object({
  id: zId.nullish(),
}).passthrough()

const anthropic = new Anthropic()

// GET — list all supplier price lists for a business
async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id')
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { data: lists } = await supabaseAdmin
    .from('supplier_price_lists')
    .select('id,supplier_name,supplier_type,file_name,uploaded_at,parsed_at,item_count,is_active')
    .eq('business_id', business_id)
    .eq('is_active', true)
    .order('uploaded_at', { ascending: false })

  return NextResponse.json({ lists: lists ?? [] })
}

// POST — upload + parse a price list (CSV/Excel text content or manual JSON)
async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, PriceListBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data

  const { business_id, supplier_name, content, file_name } = body
  if (!business_id || !supplier_name || !content) {
    return NextResponse.json({ error: 'business_id, supplier_name, content required' }, { status: 400 })
  }

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // Use Claude to parse the price list — handles any format (CSV, PDF paste, table, list)
  const parsePrompt = `You are a price list parser for an Australian retail/liquor business. Parse this supplier price list and extract every product with its pricing.

Supplier: ${supplier_name}
Content:
${content.slice(0, 8000)}

Extract every product. Return ONLY valid JSON array, no other text:
[
  {
    "product_name": "Full product name",
    "sku": "supplier SKU or null",
    "barcode": "barcode/EAN or null",
    "unit_price": 12.99,
    "case_price": 155.88,
    "case_qty": 12,
    "unit_of_measure": "750ml",
    "category": "Wine",
    "brand": "Brand name or null",
    "in_stock": true
  }
]
- unit_price = price per single unit in AUD (number, not string)
- case_price = price per carton/case in AUD (or null if not given)
- case_qty = units per case (or null)
- If only case price given, leave unit_price null
- Return [] if content is not a price list`

  let items: Array<{
    product_name: string; sku?: string; barcode?: string
    unit_price?: number; case_price?: number; case_qty?: number
    unit_of_measure?: string; category?: string; brand?: string; in_stock?: boolean
  }> = []

  try {
    const response = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 4096,
      messages: [{ role: 'user', content: parsePrompt }],
    })
    const text = response.content.filter(b => b.type === 'text').map(b => (b as {type:'text';text:string}).text).join('')
    const clean = text.replace(/```json|```/g, '').trim()
    items = JSON.parse(clean)
    if (!Array.isArray(items)) items = []
  } catch {
    return NextResponse.json({ error: 'Failed to parse price list — try a cleaner CSV format' }, { status: 400 })
  }

  // Save price list record
  const { data: list, error: listErr } = await supabaseAdmin.from('supplier_price_lists').insert({
    business_id,
    supplier_name,
    supplier_type: body.supplier_type ?? 'custom',
    file_name: file_name ?? supplier_name,
    item_count: items.length,
    parsed_at: new Date().toISOString(),
  }).select('id').single()

  if (listErr || !list) return NextResponse.json({ error: 'Failed to save price list' }, { status: 500 })

  // Save items
  if (items.length > 0) {
    const rows = items.map(item => ({
      list_id: list.id,
      business_id,
      supplier_name,
      product_name: item.product_name,
      sku: item.sku ?? null,
      barcode: item.barcode ?? null,
      unit_price: item.unit_price ?? null,
      case_price: item.case_price ?? null,
      case_qty: item.case_qty ?? null,
      unit_of_measure: item.unit_of_measure ?? null,
      category: item.category ?? null,
      brand: item.brand ?? null,
      in_stock: item.in_stock ?? true,
      effective_date: new Date().toISOString().slice(0, 10),
    }))

    // Insert in batches of 100
    for (let i = 0; i < rows.length; i += 100) {
      const { error: itemsErr } = await supabaseAdmin.from('supplier_price_items').insert(rows.slice(i, i + 100))
      if (itemsErr) return NextResponse.json({ error: 'Failed to save price list items: ' + itemsErr.message, list_id: list.id }, { status: 500 })
    }
  }

  return NextResponse.json({ ok: true, list_id: list.id, items_parsed: items.length, supplier_name })
}

// DELETE — deactivate a price list
async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, DeletePriceListBody)
  if ('error' in parsed) return parsed.error
  const { id } = parsed.data
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  // LIVE-REPAIR-4 A3 — supabaseAdmin bypasses RLS, so the caller must own the list's business
  // (same owner check GET/POST use) before it is deactivated.
  const { data: list, error: listErr } = await supabaseAdmin
    .from('supplier_price_lists').select('id,business_id').eq('id', id).maybeSingle()
  if (listErr) return NextResponse.json({ error: listErr.message }, { status: 500 })
  if (!list) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: biz, error: bizErr } = await supabase.from('businesses').select('id').eq('id', list.business_id).eq('user_id', user.id).maybeSingle()
  if (bizErr) return NextResponse.json({ error: bizErr.message }, { status: 500 })
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { error } = await supabaseAdmin.from('supplier_price_lists')
    .update({ is_active: false }).eq('id', id).eq('business_id', list.business_id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('suppliers/price-lists', _GET)
export const POST = withErrorCapture('suppliers/price-lists', _POST)
export const DELETE = withErrorCapture('suppliers/price-lists', _DELETE)
