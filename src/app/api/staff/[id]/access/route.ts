export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-8 S3 — the owner switches one person's staff app on or off (app-access.ts). The business owner only. Off signs them out everywhere. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { setAppAccess } from '@/lib/staff/app-access'
import { ownerRoute } from '@/lib/staff/team-actor'

const Body = z.object({ on: z.boolean() })
async function _POST(req: Request, { params }: { params: { id: string } }) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const r = await setAppAccess(g.bid, params.id, parsed.data.on)
  return r.ok ? NextResponse.json({ ok: true, portal_enabled: r.on }) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const POST = withErrorCapture('staff/[id]/access', _POST)
