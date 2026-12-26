export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { chatActor } from '@/lib/staff/chat'
import { inboxNew, loadInbox } from '@/lib/staff/inbox'
import { syncNotices } from '@/lib/staff/notices-store'

/** TEAM-8 — everything for the signed-in staff member in one list. ?count=1 answers with the number only, for the badge. Marking read and confirming use the notices and chat routes. */
const Query = z.object({ count: z.string().optional() }).passthrough()
async function _GET(req: Request) {
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const who = await chatActor(false)
  if (!who.ok) return NextResponse.json({ error: who.error }, { status: who.status })
  if (qp.params.get('count')) return NextResponse.json(await inboxNew(who.actor))
  // A failed look for new notices must not hide the ones already there.
  try { await syncNotices(who.actor.business_id) } catch (e) { console.error('[staff/portal/inbox] sync failed:', (e as Error).message) }
  return NextResponse.json(await loadInbox(who.actor))
}
export const GET = withErrorCapture('staff/portal/inbox', _GET)
