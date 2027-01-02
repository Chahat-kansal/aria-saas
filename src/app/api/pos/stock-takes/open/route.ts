export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// M127 — the one full count that is open in this shop, whoever started it and wherever, and how far the first count has come
// (INV-STOCK-BASELINE). Starting one is POST /api/pos/stock-takes with no lines; counting and finishing are /stock-takes/[id].
import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { countBaseline } from '@/lib/inventory/count-baseline'
import { openCount } from '@/lib/inventory/stocktake'

const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i

async function _GET(req: Request, _c: unknown, { supabase, userId, businessId }: BusinessContext) {
  const asked = new URL(req.url).searchParams.get('outlet_id')
  const outlet = asked && UUID.test(asked) ? asked : null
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
