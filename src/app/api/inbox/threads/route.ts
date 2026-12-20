export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { activeStaff, listThreads, loadSettings, loadStateDoc } from '@/lib/inbox/store'
import { applyFilter, summarise } from '@/lib/inbox/service'
import { channelReadiness, inboxTopic } from '@/lib/inbox/channels'

/**
 * INBOX-1 P1 — the shared customer inbox: every SMS, email, WhatsApp and website-chat conversation for
 * the signed-in owner's business (withBusinessContext → the owner's own business id; never a query param).
 */
async function _GET(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const filter = new URL(req.url).searchParams.get('filter') ?? 'open'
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
