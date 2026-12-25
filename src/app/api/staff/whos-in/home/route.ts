export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-7 — someone on the clock goes home sick: clocked out now, their shift ends now, the rest is opened for cover (went-home.ts). The business owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { ownerRoute } from '@/lib/staff/team-actor'
import { sendHome } from '@/lib/staff/went-home'

const Body = z.object({ staff_id: z.string().min(1).max(40), shift_id: z.string().max(80).nullable(), week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}/).nullable(), record: z.boolean().default(false) })
async function _POST(req: Request) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const r = await sendHome(g.bid, parsed.data, { user_id: g.user.id, name: 'Owner' })
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const POST = withErrorCapture('staff/whos-in/home', _POST)
