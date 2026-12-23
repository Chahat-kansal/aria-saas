export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-2 — the owner's clock rules, clock questions and job lists. GET: what is set, and how today's and yesterday's lists went. PATCH: change one part. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { questionProblem } from '@/lib/staff/clock-rules'
import { dayProgress, MOST_ITEMS, MOST_LISTS } from '@/lib/staff/job-lists'
import { requireOwner } from '@/lib/staff/owner-only'
import { loadTeamDays } from '@/lib/staff/rostered'
import { venueToday } from '@/lib/staff/schedule-week'
import { awardRestHours } from '@/lib/staff/shift-requests-store'
import { readTeamSettings, saveWorkRules } from '@/lib/staff/team-settings'

const Q = z.object({ id: z.string().min(1).max(40), text: z.string().max(120), ok: z.enum(['yes', 'no']) })
const Body = z.object({
  rules: z.object({ early_minutes: z.number().min(0).max(120).nullable(), rest: z.boolean(), full_break: z.boolean(), ask_in: z.array(Q).max(4), ask_out: z.array(Q).max(4) }).partial().optional(),
  lists: z.array(z.object({ id: z.string().min(1).max(40), name: z.string().max(40), when: z.enum(['open', 'close', 'every']), items: z.array(z.object({ id: z.string().min(1).max(40), title: z.string().max(120) })).max(MOST_ITEMS) })).max(MOST_LISTS).optional(),
})

async function _GET() {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  const tz = await resolveBusinessTimezone(o.business_id), today = venueToday(tz), before = addDaysYmd(today, -1)
  const [s, team, rest_hours] = await Promise.all([readTeamSettings(o.business_id), loadTeamDays(o.business_id, before, today, tz), awardRestHours(o.business_id)])
  if (!s.readable) return NextResponse.json({ error: 'The settings could not be read.' }, { status: 500 })
  const day = (d: string) => dayProgress(team.shifts.filter(x => x.published && x.source === 'roster' && x.start_time.slice(0, 10) === d), s.job_lists)
  return NextResponse.json({ rules: s.clock_rules, lists: s.job_lists, rest_hours, progress: [{ date: today, lists: day(today) }, { date: before, lists: day(before) }] })
}
async function _PATCH(req: Request) {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  for (const q of [...(parsed.data.rules?.ask_in ?? []), ...(parsed.data.rules?.ask_out ?? [])]) { const why = questionProblem(q.text); if (why) return NextResponse.json({ error: why }, { status: 400 }) }
  const s = await saveWorkRules(o.business_id, parsed.data)
  return NextResponse.json({ ok: true, rules: s.clock_rules, lists: s.job_lists })
}
export const GET = withErrorCapture('staff/work-rules', _GET)
export const PATCH = withErrorCapture('staff/work-rules', _PATCH)
