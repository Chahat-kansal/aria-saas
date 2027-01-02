/**
 * MS-BOOK (M199) — the waitlist, kept in agent_settings ('booking_waitlist'). An offer for a booking really holds the table: a 'pending' booking is made with the same
 * database step every booking uses, and is confirmed by the guest's yes or cancelled when the time to answer is over. Texts go through sendSMS and nowhere else.
 * 'ask': a person presses for each text. 'auto': the next party that fits is texted by itself. Server only.
 */
import { randomUUID } from 'node:crypto'
import { waitUntil } from '@vercel/functions'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { sendSMS } from '@/lib/clicksend'
import { toE164AU } from '@/lib/phone'
import { businessToday, toAESTWallClock } from '@/lib/date-au'
import { publicOrigin } from '@/lib/public/site-url'
import { makeLink, readLink } from '@/lib/staff/private-link'
import { dayAvailability, toMin } from '@/lib/booking/availability'
import { openTimes } from './open-times'
import { askFor, depositFor, type Asked } from './deposit-pay'
import { endHolds } from './deposit-store'
import { clock, inOrder, isLive, MOST, normaliseWait, offerText, placeIn, quietAt, tableForDoor, tidyWait, type Table, type WaitDoc, type Waiter } from './waitlist-rules'

export const loadWait = async (bid: string): Promise<WaitDoc> => normaliseWait((await loadDoc(bid, 'booking_waitlist')).config)
const change = <R,>(bid: string, fn: (d: WaitDoc) => { doc: WaitDoc; result?: R }) => mutateDoc<WaitDoc, R>(bid, 'booking_waitlist', normaliseWait, fn)
/** Changes one person, only if they are still where the caller thinks. Null when they are not. */
const move = async (bid: string, id: string, from: Waiter['state'][], patch: Partial<Waiter>): Promise<Waiter | null> => (await change<Waiter | null>(bid, d => {
  const w = d.list.find(x => x.id === id); if (!w || !from.includes(w.state)) return { doc: d, result: null }
  const next = { ...w, ...patch }; return { doc: { ...d, list: d.list.map(x => (x === w ? next : x)) }, result: next }
})).result ?? null
export const saveWait = (bid: string, p: Partial<Pick<WaitDoc, 'on' | 'mode' | 'minutes'>>) => change(bid, d => ({ doc: normaliseWait({ ...d, ...p }) }))

interface Shop { name: string; tz: string; slug: string | null; today: string; minute: number }
async function shopOf(bid: string, now: Date): Promise<Shop> {
  const { data, error } = await supabaseAdmin.from('businesses').select('name, timezone, slug, booking_link_slug').eq('id', bid).maybeSingle(); if (error) throw new Error('business read failed: ' + error.message)
  const b = data as { name?: string; timezone?: string | null; slug?: string | null; booking_link_slug?: string | null } | null, tz = b?.timezone || 'Australia/Melbourne', wall = toAESTWallClock(now.toISOString(), tz)
  return { name: b?.name ?? 'The venue', tz, slug: b?.booking_link_slug ?? b?.slug ?? null, today: businessToday(tz, now), minute: wall.getUTCHours() * 60 + wall.getUTCMinutes() }
}

export interface Join { kind: 'online' | 'door'; name: string; phone: string | null; party: number; date?: string; time?: string | null; service_id?: string | null }
/** Joining twice for the same thing is one place in line, the first one. */
export async function join(bid: string, j: Join, now = new Date()): Promise<{ ok: true; id: string; token: string; place: number } | { ok: false; error: string; status: number }> {
  const no = (error: string, status = 400) => ({ ok: false as const, error, status }), shop = await shopOf(bid, now), name = j.name.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 80), phone = j.phone ? toE164AU(j.phone) : null
  if (!name) return no('Please type a name.')
  if (!Number.isInteger(j.party) || j.party < 1 || j.party > 50) return no('Please say how many people are coming.')
  if (j.phone && !phone) return no('That mobile number does not look right.')
  if (j.kind === 'online') {
    if (!phone) return no('We need your mobile number to text you.')
    const day = await openTimes({ businessId: bid, date: String(j.date), serviceId: j.service_id, partySize: j.party, at: now }), slot = day.ok ? day.times.find(t => t.time === j.time) : undefined
    if (!day.ok) return no(day.error, day.status)
    if (!slot) return no('That time cannot be booked. Please choose another one.', 409)
    if (slot.available) return no('That time is free now. Go back and book it.', 409)
  }
  const w: Waiter = { id: randomUUID(), kind: j.kind, name, phone, party: j.party, date: j.kind === 'door' ? shop.today : String(j.date), time: j.kind === 'door' ? null : j.time ?? null, service_id: j.service_id ?? null, joined_at: now.toISOString(), consent_at: phone ? now.toISOString() : null, state: 'waiting', offer: null, text_failed: false, done_at: null }
  const { result } = await change<{ id: string; place: number } | null>(bid, raw => {
    const d = tidyWait(raw, shop.today, now.getTime()), had = d.list.find(x => phone && x.phone === phone && isLive(x) && x.kind === w.kind && x.date === w.date && x.time === w.time)
    if (had) return { doc: d, result: { id: had.id, place: placeIn(d.list, had.id) ?? 1 } }
    if (d.list.filter(isLive).length >= MOST) return { doc: d, result: null }
    const list = [...d.list, w]; return { doc: { ...d, list }, result: { id: w.id, place: placeIn(list, w.id) ?? 1 } }
  })
  return result ? { ok: true, ...result, token: makeLink('waitlist', bid, result.id, 1) } : no('The waitlist is full. Please call the venue.', 409)
}

/** Tables nobody is at now and no booking is about to take. null = this shop has no tables in Aria, so only staff can say. */
async function freeTables(bid: string, shop: Shop, now: Date): Promise<Table[] | null> {
  const { data, error } = await supabaseAdmin.from('pos_tables').select('id, name, display_name, seats, status, element_type').eq('business_id', bid).is('archived_at', null); if (error) throw new Error('tables read failed: ' + error.message)
  const all = ((data ?? []) as Array<{ id: string; name: string | null; display_name: string | null; seats: number | null; status: string | null; element_type: string | null }>).filter(t => (t.element_type ?? 'table') === 'table'); if (!all.length) return null
  const day = await dayAvailability({ businessId: bid, date: shop.today, partySize: 1, at: now }); if (!day.ok) throw new Error(day.error)
  return all.filter(t => (t.status ?? 'available') === 'available' && day.tableFreeAt(t.id, shop.minute)).map(t => ({ id: t.id, name: t.display_name ?? t.name, seats: t.seats ?? 0 }))
}
/** Could they have a table right now? For a booking: that very time is free again, and there is still time to answer. */
async function fits(bid: string, w: Waiter, d: WaitDoc, shop: Shop, free: Table[] | null, now: Date): Promise<{ table: Table | null } | null> {
  if (w.kind === 'door') { const t = free && w.date === shop.today ? tableForDoor(w, free, d.list) : null; return t ? { table: t } : null }
  if (w.date === shop.today && (toMin(w.time) ?? 0) <= shop.minute + d.minutes) return null
  const day = await dayAvailability({ businessId: bid, date: w.date, serviceId: w.service_id, partySize: w.party, at: now })
  return day.ok && day.times.some(t => t.time === w.time && t.available) ? { table: null } : null
}

export const HOLD_NOTE = 'Held for the waitlist', NO_ANSWER = 'waitlist_no_answer'
const giveBack = async (bid: string, bookingId: string | null | undefined, why: string) => {
  if (!bookingId) return
  const at = new Date().toISOString(), { error } = await supabaseAdmin.from('bookings').update({ status: 'cancelled', cancellation_reason: why, cancelled_at: at, updated_at: at }).eq('id', bookingId).eq('business_id', bid).eq('status', 'pending')
  if (error) throw new Error('held table not given back: ' + error.message)
}
export type Offered = { ok: true; texted: boolean; link: string } | { ok: false; error: string; status: number }
/** Holds the table and texts them. `byHand`: staff pressed, so a door party can be called even where Aria cannot see a free table. */
export async function offer(bid: string, id: string, byHand: boolean, now = new Date()): Promise<Offered> {
  const no = (error: string, status = 409): Offered => ({ ok: false, error, status }), shop = await shopOf(bid, now), doc = await loadWait(bid), w = doc.list.find(x => x.id === id)
  if (!w) return no('They are no longer on the list.', 404)
  if (w.state !== 'waiting') return no('They have already been offered a table.')
  if (w.kind === 'online') await endHolds(bid, now)
  const fit = await fits(bid, w, doc, shop, w.kind === 'door' ? await freeTables(bid, shop, now) : null, now)
  if (!fit && !(byHand && w.kind === 'door')) return no('No table that fits them is free just now.')
  const until = new Date(now.getTime() + doc.minutes * 60_000).toISOString(), plan: NonNullable<Waiter['offer']> = { at: now.toISOString(), until, table_id: fit?.table?.id ?? null, booking_id: null, texted: false }
  if (!(await move(bid, id, ['waiting'], { state: 'sending', offer: plan }))) return no('They have already been offered a table.')
  try {
    if (w.kind === 'online') {
      const { data: svc, error: svcErr } = w.service_id ? await supabaseAdmin.from('booking_services').select('duration_minutes').eq('id', w.service_id).eq('business_id', bid).maybeSingle() : { data: null, error: null }
      if (svcErr) throw new Error(svcErr.message)
      const { data, error } = await supabaseAdmin.rpc('confirm_booking_atomic', { p_business_id: bid, p_service_id: w.service_id, p_customer_name: w.name, p_customer_email: null, p_customer_phone: w.phone, p_booking_date: w.date, p_booking_time: w.time, p_duration_minutes: (svc as { duration_minutes?: number } | null)?.duration_minutes ?? 60, p_party_size: w.party, p_notes: HOLD_NOTE, p_source: 'public_form', p_table_id: null, p_seating_area: null })
      if (error) throw new Error(error.message)
      const b = data as { id?: string } | null; if (!b?.id) { await move(bid, id, ['sending'], { state: 'waiting', offer: null }); return no('That table was just taken.') }
      plan.booking_id = b.id
      const { error: e } = await supabaseAdmin.from('bookings').update({ status: 'pending', confirmed_at: null, updated_at: now.toISOString() }).eq('id', b.id).eq('business_id', bid); if (e) throw new Error(e.message)
    }
    const link = `${publicOrigin()}/book/waitlist/${makeLink('waitlist', bid, id, 1)}`
    if (!(await move(bid, id, ['sending'], { state: 'offered', offer: plan }))) { await giveBack(bid, plan.booking_id, NO_ANSWER); return no('They left the list just now.') }
    const local = toAESTWallClock(until, shop.tz), by = clock(`${local.getUTCHours()}:${String(local.getUTCMinutes()).padStart(2, '0')}`)
    const sent = w.phone && w.consent_at ? await sendSMS(w.phone, offerText(shop.name, w, by, link), { businessId: bid, category: 'transactional' }) : null
    if (sent?.ok) { await move(bid, id, ['offered'], { offer: { ...plan, texted: true } }); return { ok: true, texted: true, link } }
    // At the door staff can call out. Somebody at home hears nothing, so their table is not kept for them.
    if (w.kind === 'door' && byHand) return { ok: true, texted: false, link }
    await giveBack(bid, plan.booking_id, NO_ANSWER); await move(bid, id, ['offered'], { state: 'waiting', offer: null, text_failed: true })
    return no('The text did not go, so the table is not held. Please call them.', 502)
  } catch (e) {
    console.error('[waitlist] offer not made:', id, (e as Error).message)
    await giveBack(bid, plan.booking_id, NO_ANSWER).catch((x: Error) => console.error('[waitlist]', x.message)); await move(bid, id, ['sending', 'offered'], { state: 'waiting', offer: null })
    return no('The offer could not be made. Please try again.', 500)
  }
}

/** Offers nobody answered are over, and in 'auto' the next party that fits hears. Safe to run at any time. Returns how many were texted. */
export async function sweep(bid: string, now = new Date()): Promise<number> {
  const before = await loadWait(bid); if (!before.list.length) return 0
  const t = now.getTime(), shop = await shopOf(bid, now)
  // 'sending' for two minutes means the server stopped half-way.
  for (const w of before.list.filter(x => x.offer && ((x.state === 'offered' && Date.parse(x.offer.until) < t) || (x.state === 'sending' && Date.parse(x.offer.at) < t - 120_000)))) {
    const over = w.state === 'offered', mine = await move(bid, w.id, [w.state], over ? { state: 'lapsed', done_at: now.toISOString() } : { state: 'waiting', offer: null })
    if (mine) await giveBack(bid, w.offer!.booking_id, NO_ANSWER)
  }
  // A table held by an offer that was never written down.
  const at = now.toISOString(), { error } = await supabaseAdmin.from('bookings').update({ status: 'cancelled', cancellation_reason: NO_ANSWER, cancelled_at: at, updated_at: at }).eq('business_id', bid).eq('status', 'pending').eq('notes', HOLD_NOTE).is('deposit_amount', null).lt('created_at', new Date(t - (before.minutes + 10) * 60_000).toISOString())
  if (error) console.error('[waitlist] old holds not released:', error.message)
  let d = (await change(bid, x => ({ doc: tidyWait(x, shop.today, t) }))).doc, sent = 0; if (d.mode !== 'auto') return 0
  for (const w of inOrder(d.list).filter(x => x.state === 'waiting' && x.phone && !x.text_failed && !quietAt(shop.minute, x.date === shop.today))) {
    if (!(await fits(bid, w, d, shop, w.kind === 'door' ? await freeTables(bid, shop, now) : null, now))) continue
    if ((await offer(bid, w.id, false, now)).ok) sent++
    d = await loadWait(bid)
  }
  return sent
}
/** After something freed a table. The person who freed it never waits for this. */
export function sweepSoon(bid: string): void { waitUntil(sweep(bid).then(() => undefined, (e: Error) => console.error('[waitlist] sweep:', bid, e.message))) }
/** Every shop with somebody waiting. */
export async function sweepAll(now = new Date()): Promise<{ shops: number; texted: number; failed: number }> {
  const { data, error } = await supabaseAdmin.from('agent_settings').select('business_id, config').eq('agent_type', 'booking_waitlist').order('business_id').limit(1000); if (error) throw new Error('waitlists read failed: ' + error.message)
  const shops = ((data ?? []) as Array<{ business_id: string; config: unknown }>).filter(r => normaliseWait(r.config).list.length); let texted = 0, failed = 0
  for (const s of shops) try { texted += await sweep(s.business_id, now) } catch (e) { failed++; console.error('[waitlist] sweep:', s.business_id, (e as Error).message) }
  return { shops: shops.length, texted, failed }
}

export interface BoardRow extends Waiter { place: number | null; /** A table that fits is free: press to offer it. */ ready: boolean; table: string | null }
export interface Board { on: boolean; mode: WaitDoc['mode']; minutes: number; knows_tables: boolean; rows: BoardRow[] }
export async function board(bid: string, now = new Date()): Promise<Board> {
  await sweep(bid, now); const [d, shop] = [await loadWait(bid), await shopOf(bid, now)], free = d.list.some(w => w.kind === 'door' && isLive(w)) ? await freeTables(bid, shop, now).catch((e: Error) => { console.error('[waitlist] tables:', e.message); return null }) : []
  const rows: BoardRow[] = []
  for (const w of inOrder(d.list)) { const f = w.state === 'waiting' ? await fits(bid, w, d, shop, free, now).catch((e: Error) => { console.error('[waitlist] fit:', e.message); return null }) : null; rows.push({ ...w, place: placeIn(d.list, w.id), ready: !!f, table: f?.table?.name ?? null }) }
  return { on: d.on, mode: d.mode, minutes: d.minutes, knows_tables: free !== null, rows }
}
/** For "Needs you": a table is free for somebody who waits, and the owner wants to be asked. */
export async function readyToOffer(bid: string, now = new Date()): Promise<Array<{ id: string; name: string; party: number; kind: Waiter['kind']; date: string; time: string | null }>> {
  const d = await loadWait(bid); if (d.mode !== 'ask' || !d.list.some(w => w.state === 'waiting')) return []
  return (await board(bid, now)).rows.filter(r => r.ready).map(({ id, name, party, kind, date, time }) => ({ id, name, party, kind, date, time }))
}
/** Staff: seated, or gone. */
export async function finish(bid: string, id: string, how: 'seated' | 'left', now = new Date()): Promise<boolean> {
  const was = (await loadWait(bid)).list.find(x => x.id === id), w = await move(bid, id, ['waiting', 'sending', 'offered', 'accepted'], { state: how, done_at: now.toISOString() }); if (!w) return false
  if (how === 'left' && was?.state !== 'accepted') await giveBack(bid, w.offer?.booking_id, 'Left the waitlist')
  if (how === 'left') sweepSoon(bid); return true
}

// ── the guest's own page ─────────────────────────────────────────────────────────────────────────
export interface GuestWait { shop: string; slug: string | null; name: string; party: number; kind: Waiter['kind']; date: string; time: string | null; state: Waiter['state']; place: number | null; until: string | null; timezone: string; deposit: Asked | null; /** After a yes: really booked, or still to be paid here. */ booked: boolean; pay_at: string | null }
export async function guestWait(token: string, now = new Date()): Promise<GuestWait | null> {
  const t = readLink('waitlist', token); if (!t) return null
  const [d, shop] = await Promise.all([loadWait(t.businessId), shopOf(t.businessId, now)]), w = d.list.find(x => x.id === t.id); if (!w) return null
  const over = w.state === 'offered' && !!w.offer && Date.parse(w.offer.until) < now.getTime()
  let booked = false, pay_at: string | null = null
  if (w.state === 'accepted' && w.offer?.booking_id) {
    const { data, error } = await supabaseAdmin.from('bookings').select('status, booking_token').eq('id', w.offer.booking_id).eq('business_id', t.businessId).maybeSingle(); if (error) throw new Error('booking read failed: ' + error.message)
    const b = data as { status: string | null; booking_token: string | null } | null; booked = b?.status === 'confirmed'; pay_at = b?.status === 'pending' && b.booking_token ? `/book/deposit/${b.booking_token}` : null
  }
  return { booked, pay_at, shop: shop.name, slug: shop.slug, name: w.name, party: w.party, kind: w.kind, date: w.date, time: w.time, state: over ? 'lapsed' : w.state === 'sending' ? 'waiting' : w.state, place: over ? null : placeIn(d.list, w.id), until: w.state === 'offered' ? w.offer?.until ?? null : null, timezone: shop.tz, deposit: w.state === 'offered' && w.kind === 'online' ? await depositFor(t.businessId, w.party, shop.name) : null }
}
export type Answer = { ok: true; pay_url?: string; manage_url?: string } | { ok: false; error: string; status: number }
export async function answer(token: string, what: 'yes' | 'no' | 'leave', agreed: number | null, now = new Date()): Promise<Answer> {
  const no = (error: string, status = 409): Answer => ({ ok: false, error, status }), t = readLink('waitlist', token); if (!t) return no('Not found', 404)
  const bid = t.businessId, w = (await loadWait(bid)).list.find(x => x.id === t.id); if (!w) return no('You are no longer on this list.', 404)
  if (what !== 'yes') {
    const from: Waiter['state'][] = what === 'no' ? ['offered'] : ['waiting', 'offered'], gone = await move(bid, w.id, from, { state: what === 'no' ? 'declined' : 'left', done_at: now.toISOString() })
    if (gone) { await giveBack(bid, gone.offer?.booking_id, 'Said no on the waitlist'); sweepSoon(bid) }
    return { ok: true }
  }
  if (w.state !== 'offered' || !w.offer || Date.parse(w.offer.until) < now.getTime()) return no('The time to answer is over, so the table was offered to the next person.')
  const shop = await shopOf(bid, now), dep = w.kind === 'online' ? await depositFor(bid, w.party, shop.name) : null
  if (dep && agreed !== dep.cents) return no('This booking needs a deposit. Please read the terms and press again.')
  if (!(await move(bid, w.id, ['offered'], { state: 'accepted', done_at: w.kind === 'online' ? now.toISOString() : null }))) return no('This offer has just ended.')
  if (w.kind === 'door' || !w.offer.booking_id) return { ok: true }
  const { data, error } = await supabaseAdmin.from('bookings').update({ status: dep ? 'pending' : 'confirmed', confirmed_at: dep ? null : now.toISOString(), notes: 'From the waitlist', /* the booking begins with their yes: the time to pay a deposit is counted from here */ created_at: now.toISOString(), updated_at: now.toISOString() }).eq('id', w.offer.booking_id).eq('business_id', bid).eq('status', 'pending').select('id, booking_token').maybeSingle()
  if (error) { await move(bid, w.id, ['accepted'], { state: 'offered', done_at: null }); throw new Error('booking not confirmed: ' + error.message) }
  const b = data as { id: string; booking_token: string | null } | null; if (!b) return no('The time to answer is over, so the table was offered to the next person.')
  if (dep) { const page = await askFor(bid, { id: b.id, token: String(b.booking_token), name: shop.name }, dep, now); return 'url' in page ? { ok: true, pay_url: page.url } : no(page.error, page.status) }
  return { ok: true, ...(shop.slug && b.booking_token ? { manage_url: `/book/${shop.slug}/manage?token=${b.booking_token}` } : {}) }
}
