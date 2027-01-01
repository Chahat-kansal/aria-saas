export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** MS-OFF-SWITCH — "3 bookings yesterday were not marked: did they come?" The owner's answer. Tells no guest anything. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { ownerRoute } from '@/lib/staff/team-actor'
import { answerUnmarked } from '@/lib/bookings/unmarked'

const Body = z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), ids: z.array(z.string().uuid()).min(1).max(300), came: z.boolean() }).passthrough()

async function _POST(req: Request) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const r = await answerUnmarked(g.bid, parsed.data.day, parsed.data.ids, parsed.data.came)
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: 500 }) : NextResponse.json({ ok: true, changed: r.changed })
}
export const POST = withErrorCapture('bookings/unmarked', _POST)
