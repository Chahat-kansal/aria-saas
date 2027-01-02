export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** BEAT-THEM-1 — make room: who on the waitlist could fit if others moved, or a party on the phone; move them on a press; put them back. No AI call. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { toE164AU } from '@/lib/phone'
import { toMin } from '@/lib/booking/availability'
import { bookAfter, canMoveInOne, look, makeRoom, moveAndBook, recentMoves, STAFF_MINUTES, undoMoves, type Looked } from '@/lib/bookings/make-room'
import { loadWait, offer } from '@/lib/bookings/waitlist'
import { inOrder, type Waiter } from '@/lib/bookings/waitlist-rules'
import { partyWords } from '@/lib/bookings/open-times'
import { changeMoves, loadMoves } from '@/lib/bookings/table-moves'
import { resolveMembership } from '@/lib/access/membership'
import type { RoomWant } from '@/lib/bookings/make-room-rules'
import { toAESTWallClock } from '@/lib/date-au'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), party = z.number().int().min(1).max(50)
const Query = z.object({ date: day.optional(), time: time.optional(), party: z.string().regex(/^\d{1,2}$/).optional() }).passthrough()
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('waiter'), id: z.string().uuid(), key: z.string().max(600) }),
  z.object({ action: z.literal('book'), date: day, time, party, key: z.string().max(600), name: z.string().trim().min(1).max(80), phone: z.string().max(30).nullish() }),
  z.object({ action: z.literal('auto'), on: z.boolean() }),
  z.object({ action: z.literal('undo'), id: z.string().uuid() }),
])
/** What somebody on the waitlist needs: a booking their own time, a party at the door a table now. */
async function wantOf(bid: string, w: Waiter, now: Date): Promise<{ date: string; want: RoomWant }> {
  if (w.kind === 'online') {
    const svc = w.service_id ? await supabaseAdmin.from('booking_services').select('duration_minutes').eq('id', w.service_id).eq('business_id', bid).maybeSingle() : { data: null, error: null }
    if (svc.error) throw new Error('service read failed: ' + svc.error.message)
    return { date: w.date, want: { party: w.party, start: toMin(w.time) ?? 0, duration: (svc.data as { duration_minutes?: number } | null)?.duration_minutes ?? STAFF_MINUTES } }
  }
  const { data, error } = await supabaseAdmin.from('businesses').select('timezone').eq('id', bid).maybeSingle(); if (error) throw new Error('business read failed: ' + error.message)
  const n = toAESTWallClock(now.toISOString(), (data as { timezone?: string | null } | null)?.timezone ?? 'Australia/Melbourne')
  return { date: w.date, want: { party: w.party, start: n.getUTCHours() * 60 + n.getUTCMinutes(), duration: STAFF_MINUTES } }
}
async function _GET(req: Request, _c: unknown, { businessId: bid }: BusinessContext) {
  const q = validateQuery(req, Query); if ('error' in q) return q.error
  const date = q.params.get('date'), at = q.params.get('time'), n = Number(q.params.get('party'))
  if (date && at && n) return NextResponse.json(await look(bid, date, { party: n, start: toMin(at)!, duration: STAFF_MINUTES }))
  const now = new Date(), people: Array<{ id: string } & Extract<Looked, { state: 'moves' }>> = []
  for (const w of inOrder((await loadWait(bid)).list).filter(x => x.state === 'waiting').slice(0, 12)) {
    const { date: d, want } = await wantOf(bid, w, now), r = await look(bid, d, want, now)
    if (r.state === 'moves') people.push({ id: w.id, ...r })
  }
  return NextResponse.json({ people, recent: await recentMoves(bid), auto: (await loadMoves(bid)).auto })
}
async function _POST(req: Request, _c: unknown, { businessId: bid, userId }: BusinessContext) {
  const parsed = await validateBody(req, Body); if ('error' in parsed) return parsed.error
  const b = parsed.data, no = (error: string, status = 409) => NextResponse.json({ error }, { status })
  if (b.action === 'auto') {
    // Guests moved without anybody pressing: the owner's choice.
    if (!(await resolveMembership(userId, bid))?.is_owner) return no('Only the owner can change this.', 403)
    if (b.on && !(await canMoveInOne(bid))) return no('This is not switched on for Aria yet. Until then, press to make room.', 409)
    await changeMoves(bid, d => ({ doc: { ...d, auto: b.on } })); return NextResponse.json({ ok: true })
  }
  if (b.action === 'undo') { const r = await undoMoves(bid, b.id); return r.ok ? NextResponse.json({ ok: true }) : no(r.error) }
  if (b.action === 'book') {
    const phone = b.phone?.trim() ? toE164AU(b.phone) : null; if (b.phone?.trim() && !phone) return no('That phone number does not look right.', 400)
    const seen = await look(bid, b.date, { party: b.party, start: toMin(b.time)!, duration: STAFF_MINUTES })
    if (seen.state === 'moves' && seen.plan.key === b.key) {
      const one = await moveAndBook(bid, b.date, seen.floor.today, seen.plan.moves, { p_service_id: null, p_customer_name: b.name, p_customer_email: null, p_customer_phone: phone, p_booking_date: b.date, p_booking_time: b.time, p_duration_minutes: STAFF_MINUTES, p_party_size: b.party, p_notes: null, p_source: 'manual' }, partyWords(b.party))
      if (one.state === 'done') return NextResponse.json({ ok: true, table: seen.plan.table.name, booking_id: one.booking?.id ?? null })
      if (one.state === 'changed') return no('The bookings changed just now, so nothing was moved. Look again.')
    }
    const r = await makeRoom(bid, b.date, { party: b.party, start: toMin(b.time)!, duration: STAFF_MINUTES }, b.key, partyWords(b.party)); if (!r.ok) return no(r.error)
    const made = await bookAfter(bid, r.id, { date: b.date, time: b.time, party: b.party, name: b.name, phone }); return made.ok ? NextResponse.json({ ok: true, move_id: r.id, table: r.plan.table.name, booking_id: made.booking_id }) : no(made.error)
  }
  const w = (await loadWait(bid)).list.find(x => x.id === b.id && x.state === 'waiting'); if (!w) return no('They are no longer waiting.', 404)
  const { date, want } = await wantOf(bid, w, new Date()), r = await makeRoom(bid, date, want, b.key, partyWords(w.party)); if (!r.ok) return no(r.error)
  // The waitlist's own offer: it holds the table, and texts them only if they agreed to be texted.
  const o = await offer(bid, w.id, true)
  if (o.ok) return NextResponse.json({ ok: true, move_id: r.id, table: r.plan.table.name, texted: o.texted })
  const back = await undoMoves(bid, r.id); return no(o.error + (back.ok ? ' Everybody is back where they were.' : ''), o.status)
}
export const GET = withBusinessContext('bookings/make-room', _GET)
export const POST = withBusinessContext('bookings/make-room', _POST)
