export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-8 (bar 16) — a staff member says something is wrong with one of their own days. It changes no hours: it goes in front of their manager. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, zId, zNumeric } from '@/lib/api/validate'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { sayWrong } from '@/lib/staff/hours-claims'
import { noticeNow } from '@/lib/staff/notices-store'

const Body = z.object({ day: z.string(), sheet_id: zId.nullish(), start: z.string().nullish(), finish: z.string().nullish(), break_minutes: zNumeric.nullish(), why: z.string().max(600) }).passthrough()

async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const r = await sayWrong(me, parsed.data)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await noticeNow(me.business_id)
  return NextResponse.json({ ok: true, day: r.day })
}
export const POST = withErrorCapture('staff/portal/timesheets/wrong', _POST)
