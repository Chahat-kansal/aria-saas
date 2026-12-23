export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { clockState } from '@/lib/staff/time-clock'
import { punch } from '@/lib/staff/clock-punch'
import { hasAgreed, noticeWords, checksOn } from '@/lib/staff/clock-checks'
import { readOwnFields, saveOwnField } from '@/lib/staff/own-fields'
import { readTeamSettings } from '@/lib/staff/team-settings'
import { z } from 'zod'
import { validateBody, zNumeric } from '@/lib/api/validate'

// TEAM-1 — the staff member's own clock. Sent as it happens, the time is the server's, never the phone's.
// TEAM-2 — a tap made with no signal is kept on the phone and sent later with the phone's own time (`device_at`) and an
// id (`client_id`); both times are kept and the same tap is never recorded twice. A location check and a photo are taken
// only if the owner switched them on AND this person has agreed to the notice (PUT). Neither is on by default.
const ClockBody = z.object({
  action: z.enum(['in', 'break_start', 'break_end', 'out', 'missed_out']),
  break_minutes: zNumeric.nullish(),
  finished_at: z.string().nullish(),
  client_id: z.string().max(40).nullish(),
  device_at: z.string().max(40).nullish(),
  device: z.string().max(64).nullish(),
  as: z.string().max(40).nullish(),
  where: z.union([z.object({ lat: z.number(), lng: z.number(), accuracy: z.number() }), z.enum(['refused', 'unavailable'])]).nullish(),
  photo: z.string().max(600_000).nullish(),
  answers: z.record(z.enum(['yes', 'no'])).nullish(),
  anyway: z.string().max(300).nullish(),
}).passthrough()
const Agree = z.object({ agree: z.literal(true) }).passthrough()

/** What this venue checks at the clock, the notice to read, and whether this person has agreed. Nothing is on by default. */
async function _GET() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { clock, clock_rules: r } = await readTeamSettings(me.business_id), ask = { ask_in: r.ask_in, ask_out: r.ask_out }
  if (!checksOn(clock)) return NextResponse.json({ location: false, photo: false, agreed: true, notice: null, ...ask })
  const own = await readOwnFields(me.business_id, me.staff_member_id)
  return NextResponse.json({ location: clock.location, photo: clock.photo, agreed: hasAgreed(own.clock_consent, clock), notice: noticeWords(clock), ...ask })
}

async function _PUT(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, Agree)
  if ('error' in parsed) return parsed.error
  const { clock } = await readTeamSettings(me.business_id)
  if (!checksOn(clock)) return NextResponse.json({ ok: true })
  // What was agreed to is kept word for word, with when.
  const err = await saveOwnField(me.business_id, me.staff_member_id, 'clock_consent', { version: clock.version, agreed_at: new Date().toISOString(), location: clock.location, photo: clock.photo, notice: noticeWords(clock) })
  return err ? NextResponse.json({ error: err }, { status: 500 }) : NextResponse.json({ ok: true })
}

async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, ClockBody)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  const { clock, clock_rules } = await readTeamSettings(me.business_id)
  const r = await punch({ business_id: me.business_id, staff_member_id: me.staff_member_id }, {
    action: b.action, break_minutes: b.break_minutes == null ? null : Number(b.break_minutes), finished_at: b.finished_at, client_id: b.client_id, device_at: b.device_at, device: b.device, as: b.as, source: 'phone', where: b.where, photo: b.photo, answers: b.answers, anyway: b.anyway,
  }, clock, new Date(), clock_rules)
  if (!r.ok) return NextResponse.json({ error: r.error, ...(r.stop ? { stop: r.stop } : {}) }, { status: r.status })
  return NextResponse.json({ ok: true, state: clockState(r.row, new Date().toISOString()), clock_in: r.row.clock_in, clock_out: r.row.clock_out, break_minutes: r.row.break_minutes, offline: r.offline, already: r.already })
}

export const GET = withErrorCapture('staff/portal/clock', _GET)
export const PUT = withErrorCapture('staff/portal/clock', _PUT)
export const POST = withErrorCapture('staff/portal/clock', _POST)
