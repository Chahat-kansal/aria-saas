export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-7 — the owner's yes or no to a "can't work" someone asked for (availability-requests.ts). The business owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { decideAvailability } from '@/lib/staff/availability-requests'
import { syncNotices } from '@/lib/staff/notices-store'
import { ownerRoute } from '@/lib/staff/team-actor'

const Body = z.object({ status: z.enum(['approved', 'declined']) })
async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const r = await decideAvailability(g.bid, params.id, parsed.data.status === 'approved', g.user.id)
  // TEAM-8 — the person finds the answer in their inbox. The answer stands even when that cannot be written now: the next look for notices makes it.
  if (r.ok) { try { await syncNotices(g.bid) } catch (e) { console.error('[staff/availability] notice sync failed:', e instanceof Error ? e.message : String(e)) } }
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const PATCH = withErrorCapture('staff/availability/[id]', _PATCH)
