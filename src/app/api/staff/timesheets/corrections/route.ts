export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** TEAM-7 job 9 (bar 26) — a correction to a closed or paid day. Owner only: it is money. The closed timesheet itself is not changed. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ownerRoute } from '@/lib/staff/team-actor'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, zId, zNumeric } from '@/lib/api/validate'
import { noticeNow } from '@/lib/staff/notices-store'
import { makeCorrection } from '@/lib/staff/payroll-corrections'

const Body = z.object({ staff_member_id: zId, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), timesheet_id: zId.nullish(), in: z.string().nullish(), out: z.string().nullish(), break_minutes: zNumeric.nullish(), reason: z.string().nullish() }).passthrough()

async function _POST(req: Request) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  const r = await makeCorrection(g.bid, { staffId: String(b.staff_member_id), day: b.date, sheetId: b.timesheet_id ? String(b.timesheet_id) : null, in: b.in, out: b.out, breakMinutes: b.break_minutes == null ? null : Number(b.break_minutes), reason: String(b.reason ?? ''), by: g.user.id })
  if (!('refused' in r)) await noticeNow(g.bid)   // TEAM-8 — the person is told what changed, by whom and why
  return 'refused' in r ? NextResponse.json({ error: r.refused }, { status: r.status }) : NextResponse.json({ ok: true, correction: r.correction }, { status: 201 })
}
export const POST = withErrorCapture('staff/timesheets/corrections', _POST)
