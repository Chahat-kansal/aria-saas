export const dynamic = 'force-dynamic'
import { allRowsFor } from '@/lib/pos/read-all'
import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zId, zNumeric, validateQuery } from '@/lib/api/validate'
import { getBid } from '@/lib/auth/get-bid'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// M21 — a new draft purchase order header. Optional body; every field has a default.
const PurchaseOrderPostBody = z.object({
  supplier_id: zId.nullish(),
  notes: z.string().nullish(),
  expected_date: z.string().nullish(),
  subtotal: zNumeric.nullish(),
  tax_amount: zNumeric.nullish(),
  total: zNumeric.nullish(),
  // LIVE-REPAIR-5 B14 — pos/suppliers "Send PO" sends its lines here; they used to be dropped.
  lines: z.array(z.object({
    product_id: zId.nullish(),
    name: z.string().nullish(),
    sku: z.string().nullish(),
    qty: zNumeric.nullish(),
    cost: zNumeric.nullish(),
  }).passthrough()).nullish(),
}).passthrough()

// LIVE-REPAIR-5 B14 — was .maybeSingle() with no .limit(1): an owner of two active businesses got
// an error → 404. Now the canonical getBid() (active business, else oldest owned) — then, because
// every query below runs on supabaseAdmin (no RLS), the business must be OWNED by the caller, as
// before: user_active_business rows are user-writable with any business_id (RLS checks user_id only).
async function getBizId(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const bid = await getBid(supabase, userId)
  if (!bid) return null
  const { data } = await supabase.from('businesses')
    .select('id').eq('id', bid).eq('user_id', userId).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bizId = await getBizId(supabase, user.id)
  if (!bizId) return NextResponse.json({ error: 'No business' }, { status: 404 })

  const { data: orders, error: ordersErr } = await supabaseAdmin
    .from('pos_purchase_orders')
    .select('*, pos_suppliers(name, contact_email:email)')
    .eq('business_id', bizId)
    .order('created_at', { ascending: false })
    .limit(100)

  if (ordersErr) return NextResponse.json({ error: ordersErr.message }, { status: 500 })
  return NextResponse.json({ orders: orders ?? [] })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bizId = await getBizId(supabase, user.id)
  if (!bizId) return NextResponse.json({ error: 'No business' }, { status: 404 })

  const parsed = await validateOptionalBody(req, PurchaseOrderPostBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { supplier_id, notes, expected_date, subtotal, tax_amount, total, lines } = body

  // Admin client below: the supplier and any line product must be this business's.
  if (supplier_id) {
    const { data: sup, error: supErr } = await supabaseAdmin.from('pos_suppliers')
      .select('id').eq('id', supplier_id).eq('business_id', bizId).limit(1).maybeSingle()
    if (supErr) return NextResponse.json({ error: supErr.message }, { status: 500 })
    if (!sup) return NextResponse.json({ error: 'Supplier not found' }, { status: 404 })
  }
  const lineInput = (lines ?? []).filter(l => Number(l.qty) > 0)
  const askedIds = [...new Set(lineInput.map(l => l.product_id).filter((x): x is string | number => x != null).map(String))]
  const ownProducts = new Set<string>()
  if (askedIds.length) {
    const { data: prods, error: prodErr } = await allRowsFor(askedIds, some => supabaseAdmin.from('pos_products')
      .select('id').eq('business_id', bizId).in('id', some).order('id'))
    if (prodErr) return NextResponse.json({ error: prodErr.message }, { status: 500 })
    for (const p of prods ?? []) ownProducts.add(String(p.id))
    if (ownProducts.size !== askedIds.length) return NextResponse.json({ error: 'Product not found' }, { status: 404 })
  }

  const { data: order, error: err } = await supabaseAdmin
    .from('pos_purchase_orders').insert({
      business_id: bizId,
      supplier_id: supplier_id ?? null,
      notes: notes ?? null,
      status: 'draft',
      expected_date: expected_date ?? null,
      subtotal: subtotal ?? 0,
      tax_amount: tax_amount ?? 0,
      total: total ?? 0,
      created_at: new Date().toISOString(),
      source: 'aria_pos',
    }).select('id').single()

  if (err) return NextResponse.json({ error: err.message }, { status: 500 })

  if (lineInput.length && order?.id) {
    const rows = lineInput.map((l, i) => {
      const qty = Number(l.qty)
      const cost = l.cost != null && Number.isFinite(Number(l.cost)) ? Number(l.cost) : null
      return {
        business_id: bizId,
        order_id: order.id,
        product_id: l.product_id != null ? String(l.product_id) : null,
        product_name: l.name ?? '',
        product_sku: l.sku ?? null,
        sku: l.sku ?? null,
        quantity: qty,
        // M116 — this screen orders single units; saying so stops them being read as cases when they arrive.
        unit: 'item', quantity_cases: 0, quantity_items: Math.round(qty),
        // unknown cost stays unknown (null), never 0 — GROUNDING-TEETH
        unit_cost: cost,
        line_total: cost != null ? Math.round(qty * cost * 100) / 100 : null,
        sort_order: i,
      }
    })
    const { error: lineErr } = await supabaseAdmin.from('pos_purchase_order_lines').insert(rows)
    if (lineErr) return NextResponse.json({ error: `Order ${order.id} created but its lines were not saved: ${lineErr.message}`, id: order.id }, { status: 500 })
  }

  return NextResponse.json({ ok: true, id: order?.id })
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bizId = await getBizId(supabase, user.id)
  if (!bizId) return NextResponse.json({ error: 'No business' }, { status: 404 })
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  must(await supabaseAdmin.from('pos_purchase_orders').delete().eq('id', id).eq('business_id', bizId), 'pos_purchase_orders delete')
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('pos/purchase-orders', _GET)
export const POST = withErrorCapture('pos/purchase-orders', _POST)
export const DELETE = withErrorCapture('pos/purchase-orders', _DELETE)
