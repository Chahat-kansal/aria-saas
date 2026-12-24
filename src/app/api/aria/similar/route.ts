export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { GROUPS, isGroup } from '@/lib/aria/similar/ato'
import { loadComparison } from '@/lib/aria/similar/load'

/** FEAT-186 (#38) — GET ?group= : this business beside the tax office's range for its kind and size. No AI call. */
const Query = z.object({ group: z.string().max(20).optional() }).passthrough()

async function _GET(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const picked = q.params.get('group')
  if (picked && !isGroup(picked)) return NextResponse.json({ error: 'Choose a kind of shop from the list.' }, { status: 400 })
  try {
    const comparison = await loadComparison(businessId, isGroup(picked) ? picked : null)
    return NextResponse.json({ comparison, groups: Object.entries(GROUPS).map(([key, g]) => ({ key, label: g.label })) }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (e) {
    console.error('[aria/similar] failed:', (e as Error).message)
    return NextResponse.json({ error: 'Your figures could not all be read just now, so there is nothing to compare. Try again in a minute.' }, { status: 503 })
  }
}

export const GET = withBusinessContext('aria/similar', _GET)
