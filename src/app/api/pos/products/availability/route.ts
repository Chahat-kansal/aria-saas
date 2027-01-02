export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { beforeChange, keepUndo } from '@/lib/undo/store'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody, zId } from '@/lib/api/validate'
import { isSoldOut, isStockTracked, SOLD_OUT } from '@/lib/products/availability'

const Body = z.object({ product_id: zId, sold_out: z.boolean() })

/**
 * TILL-FIX-1 P1 — the one availability button: Available <-> Sold out, for an item that is not counted.
 * Kept in pos_products.status. A 'draft' is not touched: it is not on sale either way.
 */
async function _PATCH(req: Request, _context: unknown, { supabase, userId, businessId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const { product_id, sold_out } = parsed.data

  const { data: p, error } = await supabase.from('pos_products')
    .select('id, name, status, track_stock, track_inventory').eq('id', product_id).eq('business_id', businessId).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!p) return NextResponse.json({ error: 'Product not found' }, { status: 404 })
  if (p.status === 'draft') return NextResponse.json({ error: `${p.name} is still a draft. Finish it first.` }, { status: 409 })
  if (sold_out && isStockTracked(p)) {
    return NextResponse.json({ error: `${p.name} is counted, so its stock decides. Turn off "Track stock" to use this button.` }, { status: 409 })
  }
  if (isSoldOut(p) === sold_out) return NextResponse.json({ ok: true, product_id, sold_out })

  const before = await beforeChange('pos_products', businessId, [product_id], ['status'])
  const { data: changed, error: upErr } = await supabase.from('pos_products')
    .update({ status: sold_out ? SOLD_OUT : 'active', updated_at: new Date().toISOString() })
    .eq('id', product_id).eq('business_id', businessId).select('id')
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 })
  if (!changed?.length) return NextResponse.json({ error: 'Nothing was changed. You may not have permission.' }, { status: 403 })
  return NextResponse.json({ ok: true, product_id, sold_out, ...(await keepUndo({ businessId, userId, what: 'menu_availability', before: [before] })) })
}

export const PATCH = withBusinessContext('pos/products/availability', _PATCH)
