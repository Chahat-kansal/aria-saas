export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { SOURCE_ID_RE } from '@/lib/aria/evidence/ledger'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ source_id: z.string().optional(), turn_id: z.string().optional() }).passthrough()

/**
 * BRAIN-3 P2 — "show where this came from": the evidence-ledger rows behind one figure of one turn.
 *
 * GET /api/aria/evidence?turn_id=<uuid>&source_id=<id>[&source_id=<id>…]
 *
 * Owner-scoped: `businessId` is resolved by `withBusinessContext` from the signed-in owner, and every
 * read is filtered on it — a turn id from another business returns nothing. Read-only. The stored
 * result is capped in the response (PREVIEW_BYTES) so a 256 KB tool result never ships whole to a phone;
 * the cap is stated in the payload, never silent.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_SOURCES = 10
const PREVIEW_BYTES = 24_000

async function _GET(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const turnId = searchParams.get('turn_id') ?? ''
  const sourceIds = searchParams.getAll('source_id').filter(s => SOURCE_ID_RE.test(s)).slice(0, MAX_SOURCES)
  if (!UUID_RE.test(turnId)) return NextResponse.json({ error: 'turn_id must be a uuid' }, { status: 400 })

  let q = supabaseAdmin
    .from('aria_evidence_ledger')
    .select('source_id, tool_name, params, query_text, result, result_sha256, row_count, computed_at')
    .eq('business_id', businessId)
    .eq('turn_id', turnId)
  if (sourceIds.length > 0) q = q.in('source_id', sourceIds)
  const { data, error } = await q.order('source_id', { ascending: true }).limit(MAX_SOURCES)
  if (error) return NextResponse.json({ error: 'Could not read the evidence for this answer' }, { status: 500 })

  const rows = (data ?? []).map(r => {
    const full = JSON.stringify(r.result ?? null)
    const truncated = full.length > PREVIEW_BYTES
    return {
      source_id: r.source_id,
      tool_name: r.tool_name,
      params: r.params,
      query_text: r.query_text,
      row_count: r.row_count,
      computed_at: r.computed_at,
      result_sha256: r.result_sha256,
      result_preview: truncated ? full.slice(0, PREVIEW_BYTES) : full,
      result_truncated: truncated,
    }
  })
  // An empty list is a real answer — the ledger write is off the answer path and may not have landed
  // yet, or the turn predates the ledger. The client says so; it never shows an empty receipt as proof.
  return NextResponse.json({ turn_id: turnId, rows, found: rows.length })
}

export const GET = withBusinessContext('aria/evidence', _GET)
