export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30
/** TEAM-2 — "Ask about me": one question from the signed-in staff member, answered from their own records only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { askMe } from '@/lib/staff/ask-me-store'
import { resolvePortalIdentity } from '@/lib/staff/portal'

const Body = z.object({ question: z.string().trim().min(2).max(200) })
async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  return NextResponse.json(await askMe(me, parsed.data.question))
}
export const POST = withErrorCapture('staff/portal/ask', _POST)
