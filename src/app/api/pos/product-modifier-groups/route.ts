export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ product_id: z.string().optional() }).passthrough()

// M21 — binding modifier groups to one product. No in-repo caller, so widened.
const BindGroupsBody = z.object({
  product_id: zId.nullish(),
  group_ids: z.unknown(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ groups: [] })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const productId = searchParams.get('product_id')
  if (!productId) return NextResponse.json({ error: 'product_id required' }, { status: 400 })

  // Get bindings for this product
  const { data: bindings, error: bindErr } = await supabase
    .from('pos_product_modifier_groups')
    .select('group_id, override_required, override_min, override_max, display_order')
    .eq('product_id', productId)
    .order('display_order')
  if (bindErr) return NextResponse.json({ error: bindErr.message }, { status: 500 })

  if (!bindings || bindings.length === 0) return NextResponse.json({ groups: [] })

  const groupIds = bindings.map(b => b.group_id)
  const { data: groups, error: groupsErr } = await supabase.from('pos_modifier_groups').select('*').in('id', groupIds).eq('business_id', bid)
  if (groupsErr) return NextResponse.json({ error: groupsErr.message }, { status: 500 })
  const { data: mods, error: modsErr } = await supabase.from('pos_modifiers').select('*').in('group_id', groupIds).eq('business_id', bid).eq('is_active', true).order('sort_order')
  if (modsErr) return NextResponse.json({ error: modsErr.message }, { status: 500 })

  const enriched = (groups ?? []).map(g => {
    const binding = bindings.find(b => b.group_id === g.id)
    return {
      ...g,
      is_required: binding?.override_required ?? g.is_required,
      min_selections: binding?.override_min ?? g.min_selections,
      max_selections: binding?.override_max ?? g.max_selections,
      modifiers: (mods ?? []).filter(m => m.group_id === g.id),
    }
  }).sort((ga, gb) => {
    const oa = bindings.find(bnd => bnd.group_id === ga.id)?.display_order ?? 0
    const ob = bindings.find(bnd => bnd.group_id === gb.id)?.display_order ?? 0
    return oa - ob
  })

  return NextResponse.json({ groups: enriched })
}

async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, BindGroupsBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const productId: string = body.product_id as string
  const groupIds: string[] = Array.isArray(body.group_ids) ? body.group_ids : []

  // Verify product belongs to this business
  const { data: product } = await supabase.from('pos_products').select('id').eq('id', productId).eq('business_id', bid).maybeSingle()
  if (!product) return NextResponse.json({ error: 'Product not found' }, { status: 404 })

  // Idempotent replace
  const { error: delErr } = await supabase.from('pos_product_modifier_groups').delete().eq('product_id', productId)
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 })
  if (groupIds.length > 0) {
    const { error: insErr } = await supabase.from('pos_product_modifier_groups').insert(
      groupIds.map((gid, idx) => ({
        business_id: bid, // NOT NULL — left out, the old links were deleted and the new ones refused
        product_id: productId,
        group_id: gid,
        display_order: idx,
      }))
    )
    if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true, bound: groupIds.length })
}

export const GET  = withErrorCapture('pos/product-modifier-groups', _GET)
export const POST = withBusinessContext('pos/product-modifier-groups', _POST)
