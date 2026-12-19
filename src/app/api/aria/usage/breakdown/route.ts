export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { parseUsageWindow, summariseUsage, type UsageRow } from '@/lib/aria/usage-breakdown'

/**
 * PARITY-15A PHASE 4 — GET /api/aria/usage/breakdown?days=7|30
 *
 * The owner's AI usage and spend by feature and model, from `aria_ai_calls`.
 *
 * ── THE DOOR ──────────────────────────────────────────────────────────────────────────────────
 * Business comes from `withBusinessContext` (the canon rail: signed-in user → a business they OWN,
 * re-validated). The read uses supabaseAdmin (RULE 7: an RLS table read server-side) and is
 * filtered by that business_id and nothing the caller sends — there is no business_id parameter
 * to forge.
 *
 * ── NO SILENT TRUNCATION ──────────────────────────────────────────────────────────────────────
 * PostgREST caps a response at 1,000 rows. A busy month for one café can pass that, and a total
 * computed from the first 1,000 rows would be a wrong number shown as a right one. So the read
 * pages until a short page, up to MAX_ROWS, and says `truncated: true` if it ever stops early.
 *
 * ── A FAILED READ IS AN ERROR, NEVER "NO USAGE" ──────────────────────────────────────────────
 * A 503 with a message, so the page can say it could not read — RULE 7, no `catch { return [] }`.
 *
 * Why a new route rather than `/api/aria/usage`: that route has no consumer, resolves the business
 * with its own local resolver rather than the canon rail, and counts a NULL cost as 0. Changing its
 * response would be the riskier edit; it is left exactly as it was (RULE 0) and noted in the run log.
 */

const PAGE = 1000
const MAX_ROWS = 20_000

async function _GET(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const days = parseUsageWindow(new URL(req.url).searchParams.get('days'))
  if (days === null) return NextResponse.json({ error: 'days must be 7 or 30' }, { status: 400 })

  const now = new Date()
  const since = new Date(now.getTime() - days * 86_400_000).toISOString()

  const rows: UsageRow[] = []
  let truncated = false
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .from('aria_ai_calls')
      .select('agent_key, model_id, cost_usd_cents, input_tokens, output_tokens, success, created_at')
      .eq('business_id', bid)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + PAGE - 1)

    if (error) {
      console.error('[aria/usage/breakdown] read failed:', error.message)
      return NextResponse.json({ error: 'AI usage could not be read just now' }, { status: 503 })
    }
    const page = (data ?? []) as UsageRow[]
    rows.push(...page)
    if (page.length < PAGE) break
    if (rows.length >= MAX_ROWS) { truncated = true; break }
  }

  return NextResponse.json({ ...summariseUsage(rows, days, now), truncated })
}

export const GET = withBusinessContext('aria/usage/breakdown', _GET)
