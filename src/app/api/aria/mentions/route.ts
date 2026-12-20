export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { searchMentions, MENTION_TYPES, type MentionType } from '@/lib/aria/mentions'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ q: z.string().optional(), type: z.string().optional() }).passthrough()

/**
 * PARITY-10 P3 — the Ask composer's `@` list: products, staff, suppliers and customers whose name matches,
 * five of each, from the OWNER's business only (withBusinessContext resolves it server-side; no business id
 * is accepted from the client). Returns ids + display labels; the turn re-reads any picked record by id.
 */
async function _GET(req: Request, _context: unknown, { businessId }: BusinessContext) {
  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const q = (searchParams.get('q') ?? '').trim()
  const t = searchParams.get('type')
  const only = t && (MENTION_TYPES as readonly string[]).includes(t) ? (t as MentionType) : null
  if (!q) return NextResponse.json({ results: [] })
  try {
    return NextResponse.json({ results: await searchMentions(businessId, q, only) })
  } catch (e) {
    console.error('[aria/mentions] search failed:', (e as Error).message)
    return NextResponse.json({ error: 'Could not search your records just now' }, { status: 500 })
  }
}

export const GET = withBusinessContext('aria/mentions', _GET)
