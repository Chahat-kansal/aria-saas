export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// PHONE-PASS — one count on the dashboard's stocktake page. The page names a line by its product, so itemId is the product.
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody, zNumeric } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { countStocktakeLine } from '@/lib/inventory/stocktake'

const CountBody = z.object({ counted_qty: zNumeric }).passthrough()
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i

async function _PATCH(req: Request, { params }: { params: { id: string; itemId: string } }, { supabase, userId, businessId: bid }: BusinessContext) {
  if (!UUID.test(params.id) || !UUID.test(params.itemId)) return NextResponse.json({ error: 'That product could not be found.' }, { status: 404 })
  const parsed = await validateBody(req, CountBody)
  if ('error' in parsed) return parsed.error
  const counted = Number(parsed.data.counted_qty)
  if (parsed.data.counted_qty === '' || !Number.isFinite(counted) || counted < 0) return NextResponse.json({ error: 'Enter the number you counted.' }, { status: 400 })
  // The engine trusts the product id it is given, so the product is checked against this business here.
  const { data: product, error } = await supabase.from('pos_products').select('id').eq('id', params.itemId).eq('business_id', bid).maybeSingle()
  if (error) return NextResponse.json({ error: 'That count could not be saved. Try again.' }, { status: 500 })
  if (!product) return NextResponse.json({ error: 'That product could not be found.' }, { status: 404 })
  const line = await countStocktakeLine(supabase, bid, params.id, params.itemId, counted, userId)
  if (!line) return NextResponse.json({ error: 'This stocktake is finished, so counts can no longer be changed.' }, { status: 409 })
  return NextResponse.json({ item: { ...line, id: line.product_id, variance: line.variance_qty } })
}

export const PATCH = withBusinessContext('pos/stock-takes/[id]/items/[itemId]', _PATCH)
