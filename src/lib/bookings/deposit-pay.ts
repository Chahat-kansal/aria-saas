/**
 * MS-BOOK (M198) — a deposit paid by card into the shop's OWN Stripe account, through lib/payments. With no connected account there is no deposit and bookings work as
 * they did. A booking that needs one is 'pending' until Stripe's signed message says the exact amount arrived; coming back from Stripe's page confirms nothing.
 * Money goes back only when a person presses, unless the owner switched that on for guests who cancel in time. Server only.
 */
import type Stripe from 'stripe'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRowsFor } from '@/lib/pos/read-all'
import { publicOrigin } from '@/lib/public/site-url'
import { createDecision } from '@/lib/decisions/createDecision'
import { shiftInstant } from '@/lib/staff/roster-shape'
import { closePage, start, type Settled, type Started } from '@/lib/payments/pay'
import { findPayment, refundsOf, sendBack, shopAccount } from '@/lib/payments/shop-stripe'
import { sendConfirmationEmail } from '@/lib/booking/guest-email'
import { amount, depositCents, inTime, leftOn, PAGE_SEC, ruleWords, toSendBack, usedCents, type Deposit } from './deposit-rules'
import { changeDeposits, codeFor, holdEnded, loadDeposits, NOT_PAID, tidy } from './deposit-store'

export const BOOKING_KIND = 'booking_deposit'
export interface Asked { cents: number; rule: string; refund_hours: number }
/** What this booking has to pay, or null. Nothing when the owner has it off, or the shop cannot take cards. */
export async function depositFor(bid: string, party: number, shop: string): Promise<Asked | null> {
  const d = await loadDeposits(bid), cents = depositCents(d, party); if (!cents) return null
  return (await shopAccount(bid)).ok ? { cents, rule: ruleWords(cents, d.refund_hours, shop), refund_hours: d.refund_hours } : null
}

interface Row { id: string; business_id: string; status: string | null; booking_token: string | null; booking_date: string | null; booking_time: string | null; party_size: number | null; customer_name: string | null; customer_email: string | null; deposit_amount: number | null; deposit_paid: boolean | null; stripe_payment_intent_id: string | null; created_at: string | null; source: string | null; cancellation_reason: string | null; businesses: { name: string; slug: string | null; booking_link_slug: string | null; timezone: string | null } | null }
const COLS = 'id, business_id, status, booking_token, booking_date, booking_time, party_size, customer_name, customer_email, deposit_amount, deposit_paid, stripe_payment_intent_id, created_at, source, cancellation_reason, businesses(name, slug, booking_link_slug, timezone)'
async function read(by: 'id' | 'booking_token', v: string, bid?: string): Promise<Row | null> {
  let q = supabaseAdmin.from('bookings').select(COLS).eq(by, v); if (bid) q = q.eq('business_id', bid)
  const { data, error } = await q.maybeSingle(); if (error) throw new Error('booking read failed: ' + error.message)
  return data as unknown as Row | null
}
const write = async (id: string, patch: Record<string, unknown>) => { const { error } = await supabaseAdmin.from('bookings').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id); if (error) throw new Error('booking not saved: ' + error.message) }
const startsAt = (b: Row) => shiftInstant(`${String(b.booking_date).slice(0, 10)}T${String(b.booking_time ?? '00:00').slice(0, 5)}:00`, b.businesses?.timezone || 'Australia/Melbourne').getTime()
const pageOf = (token: string) => `${publicOrigin()}/book/deposit/${token}`

/** The table is taken; now it waits for the deposit. If Stripe's page cannot open, the table is given back and nothing was charged. */
export async function askFor(bid: string, b: { id: string; token: string; name: string }, a: Asked, now = new Date()): Promise<Started> {
  const give = (why: string) => write(b.id, { status: 'cancelled', cancellation_reason: why, cancelled_at: now.toISOString() }).catch((e: Error) => console.error('[deposits] table not given back:', b.id, e.message))
  try {
    await write(b.id, { status: 'pending', confirmed_at: null, deposit_amount: a.cents / 100, deposit_paid: false })
    await changeDeposits(bid, d => ({ doc: { ...tidy(d, now.getTime()), deposits: { ...tidy(d, now.getTime()).deposits, [b.id]: { code: codeFor(b.id), cents: a.cents, state: 'waiting', rule: a.rule, refund_hours: a.refund_hours, pi: null, made_at: now.toISOString(), paid_at: null, uses: [], refund: null, owed: false } } } }))
    const page = await open(bid, b, a.cents, now, now); if ('error' in page) await give(NOT_PAID)
    return page
  } catch (e) { console.error('[deposits] could not start:', (e as Error).message); await give(NOT_PAID); return { error: 'The booking could not be made. Nothing was charged. Please try again.', status: 500 } }
}
const open = (bid: string, b: { id: string; token: string; name: string }, cents: number, made: Date, now: Date) => start({ until: Math.floor(made.getTime() / 1000) + PAGE_SEC, bid, ref: 'booking:' + b.id, cents, name: `Booking deposit, ${b.name}`, back: pageOf(b.token), metadata: { kind: BOOKING_KIND, business_id: bid, booking_id: b.id } }, now)
/** The guest came back without paying and presses Pay again: the same page, for the same amount. */
export async function payAgain(token: string, now = new Date()): Promise<Started> {
  const b = await read('booking_token', token), d = b ? (await loadDeposits(b.business_id)).deposits[b.id] : undefined; if (!b || !d) return { error: 'Not found', status: 404 }
  if (d.state === 'paid') return { error: 'This deposit is already paid.', status: 409 }
  if (b.status !== 'pending' || holdEnded(b, now.getTime())) return { error: 'The time to pay has run out and the table was given back. Nothing was charged. Please book again.', status: 409 }
  return open(b.business_id, { id: b.id, token, name: b.businesses?.name ?? 'the venue' }, d.cents, new Date(d.made_at), now)
}
/** "I do not want it": Stripe's page is closed first, so nobody can pay for a table that has gone, and then the table is free at once. */
export async function giveUp(token: string): Promise<{ ok: true } | { error: string; status: number }> {
  const b = await read('booking_token', token), d = b ? (await loadDeposits(b.business_id)).deposits[b.id] : undefined; if (!b || !d) return { error: 'Not found', status: 404 }
  if (b.status === 'cancelled') return { ok: true }
  if (d.state === 'paid' || b.status !== 'pending') return { error: 'This deposit is paid. Use the link in your booking email to cancel.', status: 409 }
  if (!(await closePage(b.business_id, 'booking:' + b.id))) return { error: 'This has just been paid. Your booking will show as confirmed in a minute.', status: 409 }
  const at = new Date().toISOString(), { error } = await supabaseAdmin.from('bookings').update({ status: 'cancelled', cancellation_reason: NOT_PAID, cancelled_at: at, updated_at: at }).eq('id', b.id).eq('status', 'pending').eq('deposit_paid', false)
  if (error) throw new Error('table not released: ' + error.message)
  return { ok: true }
}

export interface GuestView { cents: number; rule: string; state: 'waiting' | 'ended' | 'paid' | 'sending' | 'sent' | 'kept' | 'owed'; /** What cancelling now means. */ if_cancelled: string | null }
export async function guestView(b: { id: string; business_id: string; status: string | null; deposit_amount?: number | null }, now = Date.now()): Promise<GuestView | undefined> {
  if (!(Number(b.deposit_amount) > 0)) return undefined
  const d = (await loadDeposits(b.business_id)).deposits[b.id], row = d ? await read('id', b.id, b.business_id) : null; if (!d || !row) return undefined
  const gone = b.status === 'cancelled', state: GuestView['state'] = d.state !== 'paid' ? (gone || holdEnded(row, now) ? 'ended' : 'waiting') : d.refund?.state === 'sent' || (d.outside ?? 0) >= d.cents ? 'sent' : d.refund ? 'sending' : d.owed ? 'owed' : gone ? 'kept' : 'paid'
  const live = state === 'paid' && leftOn(d) > 0
  return { cents: d.cents, rule: d.rule, state, if_cancelled: !live ? null : inTime(d.refund_hours, startsAt(row), now) ? `If you cancel now, your ${amount(leftOn(d))} deposit goes back to your card.` : `It is too late for the deposit to go back. If you cancel now, ${row.businesses?.name ?? 'the venue'} keeps your ${amount(leftOn(d))}.` }
}

/** Once the deposit can no longer go back, moving the booking to a later day would undo that, so the guest asks the venue. */
export async function mayMove(bid: string, id: string, now = Date.now()): Promise<boolean> {
  const d = (await loadDeposits(bid)).deposits[id]; if (!d || d.state !== 'paid') return true
  const b = await read('id', id, bid); return !b || inTime(d.refund_hours, startsAt(b), now)
}

/** Stripe's signed message, and nothing else, comes here. Exact amount, once. Throws when something is not saved, so Stripe sends it again. */
export async function settleDeposit(pi: Pick<Stripe.PaymentIntent, 'id' | 'amount_received' | 'currency' | 'metadata' | 'status'>, now = new Date()): Promise<Settled> {
  const m = (pi.metadata ?? {}) as Record<string, string>, bid = m.business_id, id = m.booking_id
  if (m.kind !== BOOKING_KIND || !bid || !id || pi.status !== 'succeeded') return 'ignored'
  const b = await read('id', id, bid), d = (await loadDeposits(bid)).deposits[id], got = amount(pi.amount_received)
  const tell = async (title: string, why: string): Promise<Settled> => {
    const ref = { ref: 'booking:' + id, payment: pi.id }
    const { data: had, error } = await supabaseAdmin.from('aria_autopilot_actions').select('id').eq('business_id', bid).eq('kind', 'card_payment_check').contains('action_data', ref).limit(1)
    if (error) throw new Error('card not looked up: ' + error.message)
    if (!had?.length && !(await createDecision({ business_id: bid, domain: 'money', kind: 'card_payment_check', title, subtitle: why, amount_cents: pi.amount_received, payload: ref, aria_reason: why, priority: 'urgent', category: 'payments' }))) throw new Error('the owner could not be told about ' + pi.id)
    return 'check'
  }
  if (!b || !d) return tell(`${got} came in for a booking Aria cannot find`, 'Look at the payment in Stripe.')
  if (d.state === 'paid' && d.pi === pi.id) return 'already'
  if (d.state === 'paid') return tell(`The deposit for ${b.customer_name ?? 'a booking'} was paid twice`, `Another ${got} came in. You may need to refund it in Stripe.`)
  if (pi.currency !== 'aud' || pi.amount_received !== d.cents) return tell(`A booking deposit does not match`, `${got} was paid by ${b.customer_name ?? 'a guest'} and the deposit is ${amount(d.cents)}. The booking has not been confirmed.`)
  // The booking first: a second try finds it as it is and carries on.
  const late = b.status === 'cancelled', fresh = b.status === 'pending'
  await write(id, { deposit_paid: true, paid_at: now.toISOString(), payment_amount: d.cents / 100, stripe_payment_intent_id: pi.id, ...(fresh ? { status: 'confirmed', confirmed_at: now.toISOString() } : {}) })
  const { result: mine } = await changeDeposits<boolean>(bid, x => (x.deposits[id]?.state === 'paid' ? { doc: x, result: false } : { doc: { ...x, deposits: { ...x.deposits, [id]: { ...(x.deposits[id] ?? d), state: 'paid', pi: pi.id, paid_at: now.toISOString(), owed: late } } }, result: true }))
  if (!mine) return 'already'
  const biz = b.businesses
  if (!late && b.customer_email && b.booking_token) await sendConfirmationEmail({ to: b.customer_email, customerName: b.customer_name ?? '', businessName: biz?.name ?? 'the venue', bookingDate: String(b.booking_date).slice(0, 10), bookingTime: b.booking_time, timezone: biz?.timezone || 'Australia/Sydney', slug: biz?.booking_link_slug ?? biz?.slug ?? null, token: b.booking_token }).catch((e: Error) => console.error('[deposits] confirmation email:', e.message))
  return 'paid'
}

/**
 * A booking was called off. By the shop: the guest's money goes back. By the guest: only if it was in time. Here it is marked as owed and stays in front of the owner
 * until a person sends it. Returns what the guest is told, or null when no deposit was paid.
 */
export async function calledOff(bid: string, id: string, by: 'guest' | 'shop', now = new Date()): Promise<string | null> {
  const doc = await loadDeposits(bid), d = doc.deposits[id]; if (!d || d.state !== 'paid' || d.refund || leftOn(d) <= 0) return null
  const b = await read('id', id, bid); if (!b) return null
  if (by === 'guest' && !inTime(d.refund_hours, startsAt(b), now.getTime())) return `Your ${amount(leftOn(d))} deposit is kept, as the booking was cancelled after the time you agreed to.`
  await changeDeposits(bid, x => ({ doc: x.deposits[id] ? { ...x, deposits: { ...x.deposits, [id]: { ...x.deposits[id], owed: true } } } : x }))
  if (by === 'guest' && doc.auto_refund) { const r = await refundDeposit(bid, id, now); if (r.ok) return `Your ${amount(r.cents)} deposit is on its way back to your card. Banks can take some days to show it.` }
  return `Your ${amount(leftOn(d))} deposit will go back to your card. ${b.businesses?.name ?? 'The venue'} has been asked to send it.`
}
/** The owner changed a cancelled booking back: the deposit is for the bill again. */
export const backOn = (bid: string, id: string) => changeDeposits(bid, x => ({ doc: x.deposits[id]?.owed && !x.deposits[id].refund ? { ...x, deposits: { ...x.deposits, [id]: { ...x.deposits[id], owed: false } } } : x }))

export type Sent = { ok: true; cents: number } | { ok: false; error: string; status: number }
const no = (error: string, status = 409): Sent => ({ ok: false, error, status })
/** What is left goes back to the card that paid. It is taken off the deposit first, so no till can spend it meanwhile. Pressing twice sends it once. */
export async function refundDeposit(bid: string, id: string, now = new Date()): Promise<Sent> {
  const { result } = await changeDeposits<{ d: Deposit; n: number; cents: number } | null>(bid, x => {
    const d = x.deposits[id]; if (!d || d.state !== 'paid' || !d.pi) return { doc: x, result: null }
    if (d.refund) return { doc: x, result: { d, n: d.refund.n, cents: d.refund.state === 'sent' ? 0 : d.refund.cents } }
    const cents = leftOn(d); if (cents <= 0) return { doc: x, result: { d, n: 0, cents: 0 } }
    const n = Math.floor(now.getTime() / 1000)
    return { doc: { ...x, deposits: { ...x.deposits, [id]: { ...d, refund: { state: 'sending', cents, n, at: now.toISOString() } } } }, result: { d, n, cents } }
  })
  if (!result) return no('This deposit has not been paid, so there is nothing to send back.')
  if (result.cents <= 0) return no(result.d.refund ? 'This deposit already went back.' : 'This deposit has already come off a bill. Refund the sale first.')
  const set = (refund: Deposit['refund']) => changeDeposits(bid, x => ({ doc: { ...x, deposits: { ...x.deposits, [id]: { ...x.deposits[id], refund, ...(refund?.state === 'sent' ? { owed: false } : {}) } } } }))
  const f = await findPayment(bid, result.d.pi!); if (!f) { await set(null); return no('Aria cannot see this payment any more. Refund it in your own Stripe account.') }
  try { await sendBack(f, result.cents, `${f.pi.id}:${result.n}`) } catch (e) {
    console.error('[deposits] refund not sent:', id, (e as Error).message)
    // Stripe said no, as opposed to not answering: only then is the money still on the deposit.
    if (!['StripeInvalidRequestError', 'StripeCardError', 'StripePermissionError'].includes((e as { type?: string }).type ?? '')) return no('Stripe did not answer, so Aria does not know if the money went back. Press refund again: it can never be sent twice.', 502)
    await set(null); return no('Stripe refused this refund, so nothing was changed. Look at the payment in Stripe: the balance there may be too low.')
  }
  await set({ state: 'sent', cents: result.cents, n: result.n, at: now.toISOString() })
  return { ok: true, cents: result.cents }
}

/**
 * A refund made inside Stripe, or one of Aria's that failed there, read back from Stripe's own list. Running it again changes nothing. What went back can no longer come
 * off a bill. When it had already come off one, the shop has given it twice, and the owner is told once.
 */
export async function readBackDeposit(bid: string, id: string): Promise<'nothing' | 'part' | 'done' | 'owed'> {
  const d0 = (await loadDeposits(bid)).deposits[id]; if (!d0?.pi) return 'nothing'
  const f = await findPayment(bid, d0.pi); if (!f) return 'nothing'
  const all = await refundsOf(f); let outside = 0, ours = 0; for (const r of all) if (r.live) { if (r.aria) ours += r.cents; else outside += r.cents }
  const { result } = await changeDeposits<{ d: Deposit; failed: boolean }>(bid, x => {
    const d = x.deposits[id], failed = d.refund?.state === 'sent' && ours < d.refund.cents, next: Deposit = { ...d, outside, ...(failed ? { refund: null, owed: true } : {}) }
    if (!leftOn(next) && !next.refund) next.owed = false
    return { doc: { ...x, deposits: { ...x.deposits, [id]: next } }, result: { d: next, failed } }
  })
  const { d, failed } = result!, twice = usedCents(d) + outside - d.cents
  if (twice > 0) {
    const ref = { ref: 'deposit-twice:' + id }, { data: had, error } = await supabaseAdmin.from('aria_autopilot_actions').select('id').eq('business_id', bid).eq('kind', 'card_payment_check').contains('action_data', ref).limit(1); if (error) throw new Error('card not looked up: ' + error.message)
    const why = `${amount(outside)} of this deposit was sent back in Stripe, and ${amount(usedCents(d))} of it had already come off a bill. That is ${amount(twice)} more than the guest paid.`
    if (!had?.length && !(await createDecision({ business_id: bid, domain: 'money', kind: 'card_payment_check', title: 'A booking deposit was given back twice', subtitle: why, amount_cents: twice, payload: ref, aria_reason: why, priority: 'high', category: 'payments' }))) throw new Error('the owner could not be told about ' + id)
  }
  return failed ? 'owed' : outside >= d.cents ? 'done' : all.length ? 'part' : 'nothing'
}

/** For "Needs you": guests' money, waiting for a person. */
export async function depositsOwed(bid: string): Promise<Array<{ id: string; name: string; cents: number }>> {
  const owed = Object.entries((await loadDeposits(bid)).deposits).map(([id, d]) => ({ id, cents: toSendBack(d) })).filter(x => x.cents > 0); if (!owed.length) return []
  const { data, error } = await allRowsFor(owed.map(x => x.id), some => supabaseAdmin.from('bookings').select('id, customer_name').eq('business_id', bid).in('id', some).order('id'))
  if (error) throw new Error('bookings read failed: ' + error.message)
  return owed.map(x => ({ ...x, name: (data as Array<{ id: string; customer_name: string | null }> | null)?.find(b => b.id === x.id)?.customer_name || 'a guest' }))
}
