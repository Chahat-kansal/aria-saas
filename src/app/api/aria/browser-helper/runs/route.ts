export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { resolveMembership } from '@/lib/access/membership'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { runCartFill } from '@/lib/browser-helper/runner'
import { normaliseSiteDomain } from '@/lib/browser-helper/guard'

/**
 * PARITY-14+15 P3 (L1) — cart-fill runs.
 *   GET  → { approved_orders[], runs[] } — the approved orders that can be sent to a site, and the last 10 runs.
 *   POST { draft_id, domain } — OWNER-ONLY. Fills the site's cart from an APPROVED order and stops before
 *        checkout. Synchronous (≤ 300 s); returns the outcome with the live-view link. 6 runs/hour/business.
 */
const NO_STORE = { 'Cache-Control': 'private, no-store' }
const RunBody = z.object({ draft_id: z.string(), domain: z.string() }).passthrough()

async function _GET(_req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const [orders, runs] = await Promise.all([
    supabaseAdmin.from('purchase_order_drafts').select('id, supplier_name, week_starting, approved_at, items, total_cost_cents')
      .eq('business_id', businessId).eq('status', 'approved').order('approved_at', { ascending: false }).limit(20),
    supabaseAdmin.from('aria_action_log').select('id, entity_ids, before_state, after_state, executed_at, message_excerpt')
      .eq('business_id', businessId).eq('action_type', 'browser_cart_fill').order('executed_at', { ascending: false }).limit(10),
  ])
  if (orders.error || runs.error) return NextResponse.json({ error: 'Could not read orders and runs.' }, { status: 503, headers: NO_STORE })
  return NextResponse.json({
    approved_orders: ((orders.data ?? []) as Array<Record<string, unknown>>).map(o => ({
      id: o.id, supplier_name: o.supplier_name, week_starting: o.week_starting, approved_at: o.approved_at,
      lines: Array.isArray(o.items) ? (o.items as unknown[]).length : 0,
      total: o.total_cost_cents === null || o.total_cost_cents === undefined ? null : Number(o.total_cost_cents) / 100,
    })),
    runs: (runs.data ?? []).map(r => ({ id: r.id, draft_id: (r.entity_ids as string[] | null)?.[0] ?? null, site: (r.before_state as { site?: string } | null)?.site ?? null, at: r.executed_at, ...(r.after_state as Record<string, unknown> ?? {}) })),
  }, { headers: NO_STORE })
}

async function _POST(req: Request, _ctx: unknown, { businessId, userId }: BusinessContext) {
  const m = await resolveMembership(userId, businessId)
  if (!m?.is_owner) return NextResponse.json({ error: 'Only the business owner can send an order to a supplier website.' }, { status: 403, headers: NO_STORE })
  const parsed = await validateBody(req, RunBody)
  if ('error' in parsed) return parsed.error
  const draftId = parsed.data.draft_id
  const domain = normaliseSiteDomain(parsed.data.domain)
  if (!/^[0-9a-f-]{36}$/i.test(draftId) || !domain) return NextResponse.json({ error: 'draft_id and domain required' }, { status: 400, headers: NO_STORE })
  const rl = await rateLimit('browser-helper:run:' + businessId, 6, 3600, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const out = await runCartFill({ businessId, userId, draftId, domain })
  const status = out.status === 'stopped_before_checkout' ? 200 : out.status === 'refused' ? 409 : 502
  return NextResponse.json(out, { status, headers: NO_STORE })
}

export const GET = withBusinessContext('aria/browser-helper/runs', _GET)
export const POST = withBusinessContext('aria/browser-helper/runs', _POST)
