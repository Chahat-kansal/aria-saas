export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// LIVE-REPAIR-5 A4 — PATCH spread everything but variation_id, so a request could rewrite
// business_id, id or created_at, or move the variation onto any product. Writable = live
// pos_item_variations columns (18 Dec 2026) minus id, business_id, created_at and updated_at (set
// below); a new product_id must pass the same ownership check as the URL's product.
const VARIATION_WRITABLE = ['product_id', 'name', 'price', 'size_key', 'is_default', 'display_order'] as const
const VariationPatchBody = z.object({ variation_id: zId.nullish(), product_id: zId.nullish() }).passthrough()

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

  const { data, error } = await supabase.from('pos_item_variations').select('*').eq('product_id', id).order('display_order')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, data: data ?? [] })
}

async function _POST(req: Request, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const product = await requireCafeProduct(supabase, user.id, id)
  if (!product) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (product === 'not_cafe') return NextResponse.json({ error: 'Modifier system is cafe-only at this stage' }, { status: 403 })

  const { name, price, size_key, is_default = false, display_order = 0 } = await req.json()
  const { data, error } = await supabase
    .from('pos_item_variations')
    .insert({ product_id: id, business_id: (product as any).business_id, name, price, size_key, is_default, display_order })
    .select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, data })
}

async function _PATCH(req: Request, { params }: Params) {
  const { id: productId } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const product = await requireCafeProduct(supabase, user.id, productId)
  if (!product) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (product === 'not_cafe') return NextResponse.json({ error: 'Modifier system is cafe-only at this stage' }, { status: 403 })

  const parsed = await validateBody(req, VariationPatchBody)
  if ('error' in parsed) return parsed.error
  const { variation_id, ...rest } = parsed.data as Record<string, unknown>
  if (!variation_id) return NextResponse.json({ error: 'variation_id required' }, { status: 400 })
  const updates: Record<string, unknown> = {}
  for (const k of VARIATION_WRITABLE) if (k in rest) updates[k] = rest[k]
  if ('product_id' in updates && String(updates.product_id) !== productId) {
    const target = await requireCafeProduct(supabase, user.id, String(updates.product_id))
    if (!target || target === 'not_cafe' || (target as any).business_id !== (product as any).business_id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
  }

  const { data, error } = await supabase.from('pos_item_variations').update({ ...updates, updated_at: new Date().toISOString() }).eq('id', variation_id as string).eq('product_id', productId).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, data })
}

async function _DELETE(req: Request, { params }: Params) {
  const { id: productId } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const product = await requireCafeProduct(supabase, user.id, productId)
  if (!product) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (product === 'not_cafe') return NextResponse.json({ error: 'Modifier system is cafe-only at this stage' }, { status: 403 })

  const variation_id = new URL(req.url).searchParams.get('variation_id')
  if (!variation_id) return NextResponse.json({ error: 'variation_id required' }, { status: 400 })
  await supabase.from('pos_item_variations').delete().eq('id', variation_id).eq('product_id', productId)
  return NextResponse.json({ ok: true })
}

export const GET    = withErrorCapture('pos/products/[id]/variations', _GET)
export const POST   = withErrorCapture('pos/products/[id]/variations', _POST)
export const PATCH  = withErrorCapture('pos/products/[id]/variations', _PATCH)
export const DELETE = withErrorCapture('pos/products/[id]/variations', _DELETE)