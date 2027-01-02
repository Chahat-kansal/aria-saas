export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// M127 — the one full count that is open in this shop, whoever started it and wherever, and how far the first count has come
// (INV-STOCK-BASELINE). Starting one is POST /api/pos/stock-takes with no lines; counting and finishing are /stock-takes/[id].
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { countBaseline } from '@/lib/inventory/count-baseline'
import { openCount } from '@/lib/inventory/stocktake'

async function _GET(req: Request, _c: unknown, { supabase, userId, businessId }: BusinessContext) {
  const q = validateQuery(req, z.object({ outlet_id: z.string().uuid().optional() }).passthrough())
  if ('error' in q) return q.error
  const outlet = q.params.get('outlet_id')
  try {
    const baseline = await countBaseline(supabase, businessId, outlet)
    const open = baseline.outlet_id ? await openCount(supabase, businessId, baseline.outlet_id, userId) : null
    return NextResponse.json({ open, baseline: { ...baseline, never: baseline.never.slice(0, 500), never_total: baseline.never.length } })
  } catch (e) {
    console.error('[stock-takes/open]', (e as Error).message)
    return NextResponse.json({ error: 'Aria could not look at your counts just now. Try again.' }, { status: 500 })
  }
}

export const GET = withBusinessContext('pos/stock-takes/open', _GET)
