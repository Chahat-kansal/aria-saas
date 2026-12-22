export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { activeStaff, listThreads, loadSettings, loadStateDoc } from '@/lib/inbox/store'
import { applyFilter, summarise } from '@/lib/inbox/service'
import { channelReadiness, inboxTopic } from '@/lib/inbox/channels'

/**
 * INBOX-1 P1 — the shared customer inbox: every SMS, email, WhatsApp and website-chat conversation for
 * the signed-in owner's business (withBusinessContext → the owner's own business id; never a query param).
 */
// M21 WALL 11b — the query keys this route reads (all optional; nothing refused yet).
const RouteQuery = z.object({ 'filter': z.string().optional() }).passthrough()

async function _GET(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const filter = qp.params.get('filter') ?? 'open'
  const [rows, doc, staff, settings] = await Promise.all([listThreads(businessId, 120), loadStateDoc(businessId), activeStaff(businessId), loadSettings(businessId)])
  const all = summarise(rows, doc)
  const byId = new Map(rows.map(r => [r.id, r]))
  const threads = applyFilter(all, filter, byId).sort((a, b) => Date.parse(b.last_at) - Date.parse(a.last_at))
  return NextResponse.json({
    threads,
    counts: {
      open: applyFilter(all, 'open').length,
      unassigned: applyFilter(all, 'unassigned').length,
      waiting: applyFilter(all, 'waiting', byId).length,
      proposals: applyFilter(all, 'proposals').length,
      unread: all.filter(t => t.unread && t.state.status !== 'closed').length,
    },
    staff,
    settings,
    channels: channelReadiness(),
    realtime: { topic: inboxTopic(businessId) },
  })
}

export const GET = withBusinessContext('inbox/threads', _GET)
