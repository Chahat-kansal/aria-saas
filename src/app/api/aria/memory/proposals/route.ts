export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { listProposals, confirmProposal, dismissProposal } from '@/lib/aria/feedback/rule-proposals'

/**
 * FEEDBACK-LEARN-1 P2 — HOUSE RULES ARIA SUGGESTS FROM REPEATED 👎s. The owner decides; nothing applies
 * until they confirm.
 *   GET                                → { proposals: [{ id, topic, topic_label, rule, evidence_count, question, created_at }] }
 *   POST { id, action: 'confirm', content? } → the proposal becomes an active house rule (the owner may reword it)
 *   POST { id, action: 'dismiss' }           → "Not now": soft, re-proposed only after new 👎s on that topic
 * Business-scoped by withBusinessContext; every query in rule-proposals.ts carries business_id.
 */
const Body = z.object({
  id: z.string(),
  action: z.enum(['confirm', 'dismiss']),
  content: z.string().nullish(),
}).passthrough()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function _GET(_req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const r = await listProposals(bid)
  if (!r.ok) {
    console.error('[memory/proposals] read failed:', r.error)
    return NextResponse.json({ error: 'Aria’s suggestions could not be read.' }, { status: 500 })
  }
  return NextResponse.json({ proposals: r.proposals })
}

async function _POST(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const body = await validateBody(req, Body)
  if ('error' in body) return body.error
  const { id, action, content } = body.data
  if (!UUID.test(id)) return NextResponse.json({ error: 'id must be a suggestion id' }, { status: 400 })
  const r = action === 'confirm' ? await confirmProposal(bid, id, content ?? null) : await dismissProposal(bid, id)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true })
}

export const GET = withBusinessContext('aria/memory/proposals', _GET)
export const POST = withBusinessContext('aria/memory/proposals', _POST)
