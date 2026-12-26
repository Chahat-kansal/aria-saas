export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRowsFor } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { venueMonday, venueToday } from '@/lib/staff/schedule-week'
import { loadCheckedDays } from '@/lib/staff/timesheet-check-load'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { z } from 'zod'
import { validateBody, validateQuery, zId } from '@/lib/api/validate'
import { answerQuestion, questionsOn } from '@/lib/staff/timesheet-query'
import { loadMyWeeks } from '@/lib/staff/my-hours'
import { noticeNow } from '@/lib/staff/notices-store'

// TEAM-2 — the person's answer to a question their manager asked about one of their timesheets.
const AnswerBody = z.object({ sheet_id: zId, answer: z.string().max(600) }).passthrough()

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ weeks: z.string().optional(), /** TEAM-8 — '1' asks for the weeks as timecards. An installed phone does not ask, and gets what it always did. */ cards: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const weeks = Math.min(Number(searchParams.get('weeks')) || 4, 12)
  // TEAM-1 — pay is the verified-award engine's (weekend, evening and holiday rates), or null when there is no rate on file.
  // It was hours x the base rate, which on a Sunday is less than the award.
  const timezone = await resolveBusinessTimezone(identity.business_id), today = venueToday(timezone)
  const { sheets } = await loadCheckedDays(identity.business_id, addDaysYmd(venueMonday(timezone), -7 * (weeks - 1)), today, { staffId: identity.staff_member_id })
  const { data, error } = await allRowsFor(sheets.length ? sheets.map(s => s.id) : ['00000000-0000-0000-0000-000000000000'], some => supabaseAdmin.from('pos_timesheets').select('id,clock_in,clock_out,break_minutes,status,approved,notes,allowances,staff_confirmed_at')
    .eq('business_id', identity.business_id).eq('staff_member_id', identity.staff_member_id).in('id', some)
    .order('clock_in', { ascending: false }).order('id'))
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const checked = new Map(sheets.map(s => [s.id, s]))
  // TEAM-2 — questions from the manager still waiting for an answer. The raw clock entries stay on the server.
  const questions = (data ?? []).flatMap((t: Record<string, unknown>) => questionsOn(t.allowances).filter(q => !q.answer).map(q => ({ sheet_id: String(t.id), clock_in: String(t.clock_in), text: q.text, at: q.at })))
  const timesheets = (data ?? []).map(({ allowances: _allowances, ...t }: Record<string, unknown>) => {
    const c = checked.get(String(t.id))
    return { ...t, hours_worked: c?.hours ?? 0, pay_cents: c?.pay_cents ?? null, pay_estimate: c?.pay_cents != null ? `$${(c.pay_cents / 100).toFixed(2)}` : null }
  })
  const totalHours = timesheets.reduce((s: number, t) => s + t.hours_worked, 0)
  const cards = searchParams.get('cards') === '1' ? await loadMyWeeks(identity, venueMonday(timezone), weeks, today) : null
  return NextResponse.json({ timesheets, totalHours: +totalHours.toFixed(2), timezone, questions, ...(cards ? { weeks: cards, today } : {}) })
}

async function _POST(req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, AnswerBody)
  if ('error' in parsed) return parsed.error
  const err = await answerQuestion(identity.business_id, identity.staff_member_id, String(parsed.data.sheet_id), parsed.data.answer)
  if (err) return NextResponse.json({ error: err }, { status: 409 })
  // The owner is told there is an answer.
  await noticeNow(identity.business_id)
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/portal/timesheets', _GET)
export const POST = withErrorCapture('staff/portal/timesheets', _POST)
