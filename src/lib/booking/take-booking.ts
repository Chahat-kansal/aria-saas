/**
 * V8 — taking a booking from the public, in one place: the booking page, the website chat and the phone all come through here. Moved out of
 * /api/bookings/public unchanged: the same list of times the page shows, the deposit the guest must have agreed to, and the one database step
 * that gives out a table so that two people cannot both have the last one. Who may ask, and how often, is the caller's job. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { sendConfirmationEmail } from '@/lib/booking/guest-email'
import { askFor, depositFor, type Asked } from '@/lib/bookings/deposit-pay'
import { endHolds } from '@/lib/bookings/deposit-store'
import { makesRoomByItself, openTimes, partyWords, roomNeeded } from '@/lib/bookings/open-times'
import { moveAndBook } from '@/lib/bookings/make-room'
import type { Booking } from '@/lib/bookings/move-in-one'
import { addExtraToBooking } from '@/lib/booking/booking-extra-store'
import { rememberPlaced } from '@/lib/bookings/table-moves'

export interface Wanted {
  business_id: string; service_id?: unknown; customer_name: unknown; customer_email?: unknown; customer_phone?: unknown; booking_date: unknown; booking_time?: unknown
  notes?: unknown; party_size?: unknown; table_id?: unknown; seating_area?: unknown; deposit_cents?: unknown; extra_product_id?: unknown
}
export type Taken =
  | { ok: true; booking: Record<string, unknown>; status: 'confirmed' | 'pending'; deposit?: Asked; pay_url?: string; email_sent?: boolean; extra_added?: unknown }
  | { ok: false; error: string; status: number; /** The deposit the guest has not agreed to yet. */ deposit?: Asked }

export async function takeBooking(w: Wanted, source: 'public_form' | 'website' | 'phone'): Promise<Taken> {
  const no = (error: string, status: number, deposit?: Asked): Taken => ({ ok: false, error, status, ...(deposit ? { deposit } : {}) })
  const { data: biz, error: bizErr } = await supabaseAdmin
    .from('businesses')
    .select('id,name,slug,booking_link_slug,timezone')
    .eq('id', w.business_id)
    .eq('is_active', true)
    .eq('bookings_enabled', true)
    .maybeSingle()
  if (bizErr) { console.error('[take-booking] business read failed:', bizErr.message); return no('We could not take the booking just now. Please try again.', 500) }
  if (!biz) return no('Business not found', 404)

  // EXTERNAL-1 — checked against the same list of times the page shows: not in the past, not on a day the
  // venue is closed, not a time that is taken. The browser's word was accepted for all three before.
  const party = Math.floor(Number(w.party_size) || 1)
  if (party < 1 || party > 50) return no('Please choose how many people are coming.', 400)
  if (!w.booking_time) return no('Please choose a time.', 400)
  const time = String(w.booking_time).slice(0, 5)
  await endHolds(w.business_id)
  const day = await openTimes({ businessId: w.business_id, date: String(w.booking_date), serviceId: (w.service_id as string) || null, partySize: party })
  if (!day.ok) return no(day.error, day.status)
  if (!day.open) return no('The venue is not taking bookings on that day. Please choose another date.', 409)
  if (!day.times.some(t => t.time === time && t.available)) return no('That time is not available. Please choose another one.', 409)
  // MS-BOOK (M198) — the guest must have read and agreed to this very amount. A page opened before the owner changed it is told, and shown the new one.
  const deposit = await depositFor(w.business_id, party, (biz as { name: string }).name)
  if (deposit && Math.round(Number(w.deposit_cents)) !== deposit.cents) return no('This booking needs a deposit. Please read the terms below, then confirm again. If you do not see them, reload the page.', 409, deposit)

  // BEAT-THEM-2 — a time that is open only because others can move: the moves and the booking are one database step, so nobody is moved for nothing
  // and no table is given twice. Looked at after everything else about the booking is right.
  const room = day.hasTables && day.mode === 'auto' && !w.table_id && !w.seating_area && await makesRoomByItself(w.business_id).catch(() => false)
    ? await roomNeeded(w.business_id, String(w.booking_date), time, party, day.duration).catch((e: Error) => { console.error('[take-booking] no room looked for:', e.message); return null }) : null

  // FLOOR-1 — atomic table assignment + insert in one Postgres function (same discipline as the
  // sale-path atomics: row-locks candidate tables FOR UPDATE SKIP LOCKED so two concurrent
  // confirms for the last fitting table can't both win it). Businesses with zero pos_tables rows
  // configured get byte-identical behaviour to before this migration — see the function body.
  const wanted = {
    p_business_id: w.business_id,
    p_service_id: w.service_id || null,
    p_customer_name: w.customer_name,
    p_customer_email: w.customer_email || null,
    p_customer_phone: w.customer_phone || null,
    p_booking_date: w.booking_date,
    p_booking_time: w.booking_time || null,
    p_duration_minutes: day.duration,
    p_party_size: party,
    p_notes: w.notes || null,
    p_source: source,
    p_table_id: w.table_id || null,
    p_seating_area: w.seating_area || null,
  }
  const moved = room ? await moveAndBook(w.business_id, String(w.booking_date), room.today, room.moves, wanted as Booking, partyWords(party)).catch((e: Error) => { console.error('[take-booking] not moved and booked:', e.message); return { state: 'changed' as const } }) : null
  const { data: rpcData, error: rpcError } = moved?.state === 'done' ? { data: moved.booking, error: null } : await supabaseAdmin.rpc('confirm_booking_atomic', wanted as never)
  if (rpcError) return no(rpcError.message, 500)
  // BEAT-THEM-2 — "no table left" comes back from the database as a booking with every field empty, not as nothing. Read as a booking, it told the guest
  // they were confirmed when nothing was saved.
  const taken = !(rpcData as { id?: string | null } | null)?.id
  if (taken) return no('That time was just taken — please choose another slot.', 409)
  const data = rpcData as unknown as Record<string, unknown>

  // BEAT-THEM-1 — nobody chose this table, so staff may later move it to fit somebody else in. Never holds the guest up, and when it is not written the booking simply never moves.
  if (!w.table_id && data.table_id) rememberPlaced(w.business_id, { id: String(data.id), date: String(w.booking_date), area: w.seating_area ? String(w.seating_area) : null })

  // STEAL-1 P3 — only after the booking is safely confirmed, and never able to undo it.
  const extra_added = w.extra_product_id ? await addExtraToBooking(w.business_id, String(data.id), String(w.extra_product_id)) : undefined
  const more = extra_added !== undefined ? { extra_added } : {}

  // Owner-facing audit trail — never surfaced to the public caller.
  void supabaseAdmin.from('activity_log').insert({
    business_id: w.business_id, action_type: 'public_booking_created',
    description: source === 'public_form' ? '[bookings/public] public booking form submission' : `[take-booking] booked by ${source === 'phone' ? 'phone' : 'website chat'}`,
    metadata: { booking_id: data.id, booking_date: w.booking_date, service_id: w.service_id || null } as never,
    created_at: new Date().toISOString(),
  }).then(({ error: logErr }) => { if (logErr) console.error('[non-fatal] activity_log insert failed', logErr) })

  const b = biz as { name: string; slug: string; booking_link_slug: string | null; timezone: string | null }
  if (deposit) {
    // Not confirmed until the payment arrives: the signed message from Stripe does that, and sends the email.
    const page = await askFor(w.business_id, { id: String(data.id), token: String(data.booking_token), name: b.name }, deposit)
    return 'url' in page ? { ok: true, booking: data, status: 'pending', deposit, pay_url: page.url, ...more } : no(page.error, page.status)
  }
  let email_sent: boolean | undefined
  if (w.customer_email && data.booking_token) {
    email_sent = await sendConfirmationEmail({
      to: w.customer_email as string, customerName: w.customer_name as string,
      businessName: b.name, bookingDate: String(w.booking_date),
      bookingTime: w.booking_time as string | null, timezone: b.timezone || 'Australia/Sydney',
      slug: b.booking_link_slug ?? b.slug, token: data.booking_token as string,
    })
  }
  return { ok: true, booking: data, status: 'confirmed', ...(email_sent !== undefined ? { email_sent } : {}), ...more }
}
