export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// PHONE-PASS — the dashboard's stocktake page has always called this address, and nothing was here: opening a stocktake,
// saving a count and completing one all answered 404. The counting engine (lib/inventory/stocktake.ts) already does the
// work, with its own locked rule that a count never overwrites stock; these two routes only connect the page to it.
import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { countedBefore, lastCounted } from '@/lib/inventory/count-baseline'
import { counterNames, getStocktake, submitStocktake } from '@/lib/inventory/stocktake'
import { mergeStocktakeItems } from '@/lib/inventory/stocktake-page'

const CompleteBody = z.object({ status: z.string() }).passthrough()

type Ctx = { params: { id: string } }
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i

async function _GET(_req: Request, { params }: Ctx, { supabase, userId, businessId: bid }: BusinessContext) {
  if (!UUID.test(params.id)) return NextResponse.json({ error: 'Stocktake not found' }, { status: 404 })
  const found = await getStocktake(supabase, bid, params.id)
  if (!found) return NextResponse.json({ error: 'Stocktake not found' }, { status: 404 })
  const names = await counterNames(supabase, bid, found.lines.map(l => l.counted_by), userId)
  const before = await countedBefore(supabase, bid, found.session.outlet_id, params.id, found.lines.map(l => l.product_id)).catch((e: Error) => { console.error('[stock-takes/id]', e.message); return undefined })
  // A finished stocktake shows what was counted. An open one also lists what is still to count.
  if (found.session.status !== 'in_progress') return NextResponse.json({ stock_take: found.session, items: mergeStocktakeItems(found.lines, [], new Map(), { names, counted: new Set(found.lines.map(l => l.product_id)), before }) })
  const [products, stock, at] = await Promise.all([
    allRows(supabase.from('pos_products').select('id, name').eq('business_id', bid).is('deleted_at', null).eq('is_active', true).eq('track_stock', true).not('track_inventory', 'is', false).order('name').order('id')),
    allRows(supabase.from('pos_outlet_inventory').select('product_id, items_on_hand').eq('business_id', bid).eq('outlet_id', found.session.outlet_id ?? '').order('id')),
    lastCounted(supabase, bid, found.session.outlet_id).catch((e: Error) => { console.error('[stock-takes/id]', e.message); return new Map<string, string | null>() }),
  ])
  if (products.error || stock.error) {
    console.error('[stock-takes/id]', products.error?.message ?? stock.error?.message)
    return NextResponse.json({ error: 'Your products could not be loaded. Try again.' }, { status: 500 })
  }
  const onHand = new Map((stock.data ?? []).map(r => [String(r.product_id), Number(r.items_on_hand) || 0]))
  return NextResponse.json({ stock_take: found.session, items: mergeStocktakeItems(found.lines, products.data ?? [], onHand, { names, counted: new Set([...at].filter(([, t]) => t).map(([id]) => id)), before }) })
}

// Completing is the engine's submit, called exactly as POST /api/pos/stock-takes calls it (same owner session, same actor).
async function _PATCH(req: Request, { params }: Ctx, { supabase, userId, businessId: bid }: BusinessContext) {
  if (!UUID.test(params.id)) return NextResponse.json({ error: 'Stocktake not found' }, { status: 404 })
  const parsed = await validateBody(req, CompleteBody)
  if ('error' in parsed) return parsed.error
  if (parsed.data.status !== 'completed') return NextResponse.json({ error: 'A stocktake can only be completed here.' }, { status: 400 })
  const found = await getStocktake(supabase, bid, params.id)
  if (!found) return NextResponse.json({ error: 'Stocktake not found' }, { status: 404 })
  if (found.session.status !== 'in_progress') return NextResponse.json({ error: 'This stocktake is already finished.' }, { status: 409 })
  if (!found.lines.some(l => l.counted_qty != null)) return NextResponse.json({ error: 'Count at least one product first.' }, { status: 400 })
  const result = await submitStocktake(supabase, bid, params.id, userId, 'Owner', 'owner')
  if (!result) return NextResponse.json({ error: 'This stocktake is already finished.' }, { status: 409 })
  return NextResponse.json({ success: true, variances: result.variances, reviews_raised: result.reviews_raised, reviews_failed: result.reviews_failed, counted: result.lines_counted, applied: result.committed, first_counts: result.first_counts })
}

export const GET = withBusinessContext('pos/stock-takes/[id]', _GET)
export const PATCH = withBusinessContext('pos/stock-takes/[id]', _PATCH)
