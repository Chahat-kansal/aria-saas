export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { loadItemForecasts, MOST_ITEMS } from '@/lib/forecast/item-forecast-load'

const Query = z.object({ ids: z.string().min(36), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), days: z.coerce.number().int().min(1).max(14).optional() })
const ID = /^[0-9a-f-]{36}$/i

/** M140 — ?ids=a,b&from=2027-01-08&days=7: what each item is expected to sell, the last four, and how far out it has been. No model. */
async function _GET(req: Request, _context: unknown, { businessId }: BusinessContext) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const ids = (q.params.get('ids') ?? '').split(',').filter(x => ID.test(x))
  if (!ids.length || ids.length > MOST_ITEMS) return NextResponse.json({ error: `Ask for 1 to ${MOST_ITEMS} items at a time.` }, { status: 400 })
  return NextResponse.json(await loadItemForecasts(businessId, ids, { from: q.params.get('from'), days: Number(q.params.get('days') ?? 1) }))
}
export const GET = withBusinessContext('pos/forecast/items', _GET)
