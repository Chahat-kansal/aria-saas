export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, zId, zNumeric } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { punch } from '@/lib/staff/clock-punch'
import { checkKioskPin, kioskPeople, setKioskPin } from '@/lib/staff/kiosk'
import { requireOwner } from '@/lib/staff/owner-only'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { addKiosk, kioskFromKey, revokeKiosk } from '@/lib/staff/team-settings'
import { clockState } from '@/lib/staff/time-clock'

/**
 * TEAM-2 — the wall tablet ("kiosk") clock.
 *
 * The tablet does not run on anybody's login. The owner sets it up once and it keeps its own key, which can only do two
 * things: list first names with who is on the clock, and record a clock tap for a person who types their PIN. A tap made
 * with no connection is kept on the tablet and sent later; a PIN cannot be checked offline, and the owner is told so on
 * that timesheet.
 *
 * GET   (tablet key)                  the people list.
 * POST  action 'punch'  (tablet key)  one tap.
 *       action 'my_pin' (staff login) a person sets their own tablet PIN.
 *       action 'set_pin' | 'register' | 'revoke' (owner) set someone's PIN, set up a tablet, switch a tablet off.
 */
const Tap = z.object({ action: z.enum(['in', 'break_start', 'break_end', 'out']), break_minutes: zNumeric.nullish(), client_id: z.string().max(40).nullish(), device_at: z.string().max(40).nullish(), answers: z.record(z.enum(['yes', 'no'])).nullish(), anyway: z.string().max(300).nullish() }).passthrough()
const Body = z.object({
  action: z.enum(['punch', 'my_pin', 'set_pin', 'register', 'revoke']),
  staff_id: zId.nullish(), pin: z.string().max(8).nullish(), tap: Tap.nullish(), name: z.string().max(60).nullish(), id: zId.nullish(),
}).passthrough()
const keyOf = (req: Request) => req.headers.get('x-kiosk-key')

async function _GET(req: Request) {
  const k = await kioskFromKey(keyOf(req))
  if (!k) return NextResponse.json({ error: 'This tablet is not set up as the clock, or it has been switched off.' }, { status: 401 })
  const r = k.settings.clock_rules
  return NextResponse.json({ tablet: k.name, ask_in: r.ask_in, ask_out: r.ask_out, ...(await kioskPeople(k.business_id)) })
}

async function _POST(req: Request) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data

  if (b.action === 'punch') {
    const k = await kioskFromKey(keyOf(req))
    if (!k) return NextResponse.json({ error: 'This tablet is not set up as the clock, or it has been switched off.' }, { status: 401 })
    if (!b.staff_id || !b.tap) return NextResponse.json({ error: 'Pick your name first.' }, { status: 400 })
    const staffId = String(b.staff_id)
    const { data: who, error } = await supabaseAdmin.from('staff_members').select('id').eq('id', staffId).eq('business_id', k.business_id).eq('status', 'active').maybeSingle()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!who) return NextResponse.json({ error: 'That person is not on this team.' }, { status: 404 })
    const offline = !!b.tap.device_at
    if (!offline) {
      const pin = await checkKioskPin(k.business_id, staffId, String(b.pin ?? ''))
      if (!pin.ok) return NextResponse.json({ error: pin.error }, { status: pin.status })
    }
    const r = await punch({ business_id: k.business_id, staff_member_id: staffId }, {
      action: b.tap.action, break_minutes: b.tap.break_minutes == null ? null : Number(b.tap.break_minutes), client_id: b.tap.client_id, device_at: b.tap.device_at, device: k.kiosk_id, source: 'kiosk', pin_checked: !offline, answers: b.tap.answers, anyway: b.tap.anyway,
    }, k.settings.clock, new Date(), k.settings.clock_rules)
    if (!r.ok) return NextResponse.json({ error: r.error, ...(r.stop ? { stop: r.stop } : {}) }, { status: r.status })
    return NextResponse.json({ ok: true, state: clockState(r.row, new Date().toISOString()), clock_in: r.row.clock_in, clock_out: r.row.clock_out, offline: r.offline, already: r.already })
  }

  if (b.action === 'my_pin') {
    const me = await resolvePortalIdentity()
    if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const err = await setKioskPin(me.business_id, me.staff_member_id, String(b.pin ?? ''))
    return err ? NextResponse.json({ error: err }, { status: 400 }) : NextResponse.json({ ok: true })
  }

  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  if (b.action === 'register') { const made = await addKiosk(o.business_id, String(b.name ?? 'Tablet')); return NextResponse.json({ ok: true, ...made }, { status: 201 }) }
  if (b.action === 'revoke') return (await revokeKiosk(o.business_id, String(b.id ?? ''))) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'That tablet is already off.' }, { status: 404 })
  // set_pin
  if (!b.staff_id) return NextResponse.json({ error: 'Pick a person.' }, { status: 400 })
  const { data: who, error } = await supabaseAdmin.from('staff_members').select('id').eq('id', String(b.staff_id)).eq('business_id', o.business_id).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!who) return NextResponse.json({ error: 'That person is not on this team.' }, { status: 404 })
  const err = await setKioskPin(o.business_id, String(b.staff_id), String(b.pin ?? ''))
  return err ? NextResponse.json({ error: err }, { status: 400 }) : NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/portal/kiosk', _GET)
export const POST = withErrorCapture('staff/portal/kiosk', _POST)
