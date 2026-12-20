export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, zNumeric, zFlag, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ modifier_id: z.string().optional(), pmg_id: z.string().optional(), type: z.string().optional() }).passthrough()

// M21 — attach a modifier group to a product, or (type='default') set a default modifier.
const ProductModifierPostBody = z.object({
  type: z.string().nullish(),
  modifier_id: zId.nullish(),
  quantity: zNumeric.nullish(),
  group_id: zId.nullish(),
  override_required: zFlag.nullish(),
  override_min: zNumeric.nullish(),
  override_max: zNumeric.nullish(),
  display_order: zNumeric.nullish(),
}).passthrough()

type Params = { params: Promise<{ id: string }> }

async function requireCafeProduct(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string, productId: string) {
  const { data } = await supabase
    .from('pos_products')
    .select('id, business_id, businesses!inner(user_id, industry)')
    .eq('id', productId)
    .single()
  if (!data || (data as any).businesses?.user_id !== userId) return null
  if ((data as any).businesses?.industry !== 'cafe') return 'not_cafe'
  return data
}

async function _GET(_req: Request, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const product = await requireCafeProduct(supabase, user.id, id)
  if (!product) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (product === 'not_cafe') return NextResponse.json({ error: 'Modifier system is cafe-only at this stage' }, { status: 403 })

  const [{ data: groups, error }, { data: productDefaults }] = await Promise.all([
    supabase
      .from('pos_product_modifier_groups')
      .select('*, pos_modifier_groups(*, pos_modifiers(*))')
      .eq('product_id', id)
      .order('display_order'),
    supabase
      .from('pos_product_default_modifiers')
      .select('modifier_id, quantity')
      .eq('product_id', id),
  ])

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, data: groups ?? [], product_defaults: productDefaults ?? [] })
}

async function _POST(req: Request, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const product = await requireCafeProduct(supabase, user.id, id)
  if (!product) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (product === 'not_cafe') return NextResponse.json({ error: 'Modifier system is cafe-only at this stage' }, { status: 403 })

  const parsed = await validateBody(req, ProductModifierPostBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data

  // type='default': add/update a per-product default modifier
  if (body.type === 'default') {
    const { modifier_id, quantity = 1 } = body
    const { data, error } = await supabase
      .from('pos_product_default_modifiers')
      .upsert({ product_id: id, modifier_id, business_id: (product as any).business_id, quantity }, { onConflict: 'product_id,modifier_id' })
      .select().single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, data })
  }

  // default: assign a modifier group to this product
  const { group_id, override_required, override_min, override_max, display_order = 0 } = body
  const { data, error } = await supabase
    .from('pos_product_modifier_groups')
    .insert({ product_id: id, group_id, business_id: (product as any).business_id, override_required, override_min, override_max, display_order })
    .select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, data })
}

async function _DELETE(req: Request, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const product = await requireCafeProduct(supabase, user.id, id)
  if (!product) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (product === 'not_cafe') return NextResponse.json({ error: 'Modifier system is cafe-only at this stage' }, { status: 403 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const type = searchParams.get('type')

  if (type === 'default') {
    const modifier_id = searchParams.get('modifier_id')
    if (!modifier_id) return NextResponse.json({ error: 'modifier_id required' }, { status: 400 })
    await supabase.from('pos_product_default_modifiers').delete().eq('product_id', id).eq('modifier_id', modifier_id)
    return NextResponse.json({ ok: true })
  }

  const pmg_id = searchParams.get('pmg_id')
  if (!pmg_id) return NextResponse.json({ error: 'pmg_id required' }, { status: 400 })
  await supabase.from('pos_product_modifier_groups').delete().eq('id', pmg_id).eq('product_id', id)
  return NextResponse.json({ ok: true })
}

export const GET    = withErrorCapture('pos/products/[id]/modifiers', _GET)
export const POST   = withErrorCapture('pos/products/[id]/modifiers', _POST)
export const DELETE = withErrorCapture('pos/products/[id]/modifiers', _DELETE)