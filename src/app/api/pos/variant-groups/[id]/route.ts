export const dynamic = 'force-dynamic'
import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zJsonObject } from '@/lib/api/validate'

// M21 — a variant group edit. The handler coerces name, values and affects_price itself.
const VariantGroupPatchBody = z.object({
  name: z.unknown(),
  values: z.unknown(),
  affects_price: z.unknown(),
  price_map: zJsonObject.nullish(),
}).passthrough()

async function _PATCH(req: Request, { params }: { params: { id: string } }, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, VariantGroupPatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const update: Record<string, unknown> = {}
  if (body.name !== undefined) update.name = String(body.name).trim()
  if (body.values !== undefined) update.values = Array.isArray(body.values) ? body.values : []
  if (body.affects_price !== undefined) update.affects_price = Boolean(body.affects_price)
  if (body.price_map !== undefined) update.price_map = body.price_map
  const { data, error } = await supabase.from('pos_product_variant_groups').update(update).eq('id', params.id).eq('business_id', bid).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ group: data })
}

async function _DELETE(_req: Request, { params }: { params: { id: string } }, { supabase, businessId: bid }: BusinessContext) {
  must(await supabase.from('pos_product_variant_groups').delete().eq('id', params.id).eq('business_id', bid), 'pos_product_variant_groups delete')
  return NextResponse.json({ ok: true })
}

export const PATCH = withBusinessContext('variant-groups/[id]', _PATCH)
export const DELETE = withBusinessContext('variant-groups/[id]', _DELETE)
