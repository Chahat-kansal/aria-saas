/**
 * MS-BOOK (M198) — booking deposits kept in agent_settings ('booking_deposits'), written one change at a time so two tills cannot both spend one. The booking's own row
 * says whether it was paid. This file never talks to Stripe: that is deposit-pay.ts. Server only.
 */
import { createHash } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRowsFor } from '@/lib/pos/read-all'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import type { GiftCardResult } from '@/lib/pos/gift-card'
import { NO_SHOW_REASON } from './no-show'
import { amount, HOLD_MIN, leftOn, normaliseDeposits, type Deposit, type DepositsDoc } from './deposit-rules'

export const loadDeposits = async (bid: string): Promise<DepositsDoc> => normaliseDeposits((await loadDoc(bid, 'booking_deposits')).config)
export const changeDeposits = <R,>(bid: string, fn: (d: DepositsDoc) => { doc: DepositsDoc; result?: R }) => mutateDoc<DepositsDoc, R>(bid, 'booking_deposits', normaliseDeposits, fn)
/** What staff read out or type: made from the booking, so it cannot be somebody else's by chance. */
export const codeFor = (bookingId: string) => 'BD-' + createHash('sha256').update('booking-deposit:' + bookingId).digest('hex').slice(0, 8).toUpperCase()
const byCode = (d: DepositsDoc, code: string) => Object.entries(d.deposits).find(([, x]) => x.code === code.toUpperCase().trim())

/** Over two years old and finished with: gone, so the list does not grow for ever. */
const KEEP_DAYS = 730
export const tidy = (d: DepositsDoc, now = Date.now()): DepositsDoc => ({ ...d, deposits: Object.fromEntries(Object.entries(d.deposits).filter(([, x]) => now - Date.parse(x.made_at) < KEEP_DAYS * 86_400_000)) })

const WHY = { none: 'Booking deposit not found.', unpaid: 'This deposit has not been paid.', back: 'This deposit went back to the guest.', used: 'This deposit has already been used.' }
const problem = (x: Deposit | undefined): string | null => (!x ? WHY.none : x.state !== 'paid' ? WHY.unpaid : x.refund ? WHY.back : leftOn(x) <= 0 ? WHY.used : null)
const cancelled = async (bid: string, id: string): Promise<boolean> => {
  const { data, error } = await supabaseAdmin.from('bookings').select('status').eq('id', id).eq('business_id', bid).maybeSingle()
  if (error) throw new Error('booking read failed: ' + error.message)
  return (data as { status?: string } | null)?.status === 'cancelled'
}
export async function findDeposit(bid: string, code: string): Promise<{ id: string; left: number } | { why: string }> {
  const hit = byCode(await loadDeposits(bid), code), no = problem(hit?.[1]); if (no || !hit) return { why: no ?? WHY.none }
  return (await cancelled(bid, hit[0])) ? { why: 'This booking was cancelled, so its deposit cannot be used here.' } : { id: hit[0], left: leftOn(hit[1]) }
}
/** Takes it off a bill, once for each sale. With no sale it only answers whether it could. */
export async function spendDeposit(bid: string, code: string, saleId: string | null, cents: number): Promise<GiftCardResult> {
  const before = await loadDeposits(bid), hit = byCode(before, code)
  const done = (x?: Deposit) => !!saleId && !!x?.uses.some(u => u.sale === saleId)
  if (hit && done(hit[1])) return { ok: true, already: true, balance: leftOn(hit[1]) / 100 }
  const no = (x?: Deposit) => problem(x) ?? (leftOn(x!) < cents ? `This deposit has only ${amount(leftOn(x!))} left.` : null)
  const first = no(hit?.[1]) ?? (hit && await cancelled(bid, hit[0]) ? 'This booking was cancelled, so its deposit cannot be used here.' : null)
  if (first) return { ok: false, status: 402, error: first }
  if (!saleId) return { ok: true, already: false, balance: leftOn(hit![1]) / 100 }
  const { result } = await changeDeposits<GiftCardResult>(bid, d => {
    const now = byCode(d, code); if (now && done(now[1])) return { doc: d, result: { ok: true, already: true, balance: leftOn(now[1]) / 100 } }
    const bad = no(now?.[1]); if (bad || !now) return { doc: d, result: { ok: false, status: 402, error: bad ?? WHY.none } }
    const next = { ...now[1], uses: [...now[1].uses, { sale: saleId, cents }] }
    return { doc: { ...d, deposits: { ...d.deposits, [now[0]]: next } }, result: { ok: true, already: false, balance: leftOn(next) / 100 } }
  })
  return result!
}
/** The sale was voided, or some of it refunded (`forId`, once each): that much is on the deposit again. Never more than the sale took. */
export async function giveBackDeposit(bid: string, code: string, saleId: string, forId: string, cents: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const { result } = await changeDeposits<{ ok: true } | { ok: false; error: string }>(bid, d => {
    const hit = byCode(d, code), use = hit?.[1].uses.find(u => u.sale === saleId); if (!hit || !use) return { doc: d, result: { ok: false, error: 'the sale did not use this deposit' } }
    if (use.back?.[forId] !== undefined) return { doc: d, result: { ok: true } }
    let was = 0; for (const n of Object.values(use.back ?? {})) was += n
    const uses = hit[1].uses.map(u => (u === use ? { ...u, back: { ...u.back, [forId]: Math.min(cents, u.cents - was) } } : u))
    return { doc: { ...d, deposits: { ...d.deposits, [hit[0]]: { ...hit[1], uses } } }, result: { ok: true } }
  })
  return result!
}

export interface HeldRow { code: string; name: string; party: number; date: string; time: string | null; left_cents: number }
/** Paid, not used, for bookings on one day. */
export async function heldOn(bid: string, date: string): Promise<HeldRow[]> {
  const d = await loadDeposits(bid), open = Object.entries(d.deposits).filter(([, x]) => leftOn(x) > 0); if (!open.length) return []
  const { data, error } = await allRowsFor(open.map(([id]) => id), some => supabaseAdmin.from('bookings').select('id, customer_name, party_size, booking_date, booking_time, status').eq('business_id', bid).in('id', some).order('id'))
  if (error) throw new Error('bookings read failed: ' + error.message)
  return ((data ?? []) as Array<{ id: string; customer_name: string | null; party_size: number | null; booking_date: string | null; booking_time: string | null; status: string | null }>)
    .filter(b => b.status !== 'cancelled' && String(b.booking_date).slice(0, 10) === date)
    .map(b => ({ code: d.deposits[b.id].code, name: b.customer_name || 'No name', party: b.party_size ?? 1, date, time: b.booking_time ? String(b.booking_time).slice(0, 5) : null, left_cents: leftOn(d.deposits[b.id]) }))
    .sort((a, b) => String(a.time).localeCompare(String(b.time)))
}

/** A booking that waited for its deposit longer than its table is kept. It reads the same here and where free times are worked out. */
export const holdEnded = (b: { status?: string | null; deposit_amount?: number | string | null; deposit_paid?: boolean | null; source?: string | null; created_at?: string | null }, now: number): boolean =>
  b.status === 'pending' && Number(b.deposit_amount) > 0 && b.deposit_paid !== true && b.source === 'public_form' && !!b.created_at && now - Date.parse(b.created_at) > HOLD_MIN * 60_000
export const NOT_PAID = 'deposit_not_paid'
/** Gives those tables back. Run before a table is taken, because the database counts every booking that is not cancelled. */
export async function endHolds(bid: string, now = new Date()): Promise<void> {
  const { error } = await supabaseAdmin.from('bookings').update({ status: 'cancelled', cancellation_reason: NOT_PAID, cancelled_at: now.toISOString(), updated_at: now.toISOString() })
    .eq('business_id', bid).eq('status', 'pending').eq('source', 'public_form').eq('deposit_paid', false).gt('deposit_amount', 0).lt('created_at', new Date(now.getTime() - HOLD_MIN * 60_000).toISOString())
  if (error) console.error('[deposits] unpaid bookings not released:', error.message)
}

export interface Kept { id: string; name: string; cents: number; at: string; no_show: boolean }
/**
 * Deposits the shop has earned: the guest did not come, or cancelled too late. Worked out each time from the deposit and its booking, so one that is sent back after all is
 * gone from here, and one that came off a bill was never here. Counted on the moment the booking was called off. Not a sale.
 */
export async function keptDeposits(bid: string, from: string, to: string): Promise<Kept[]> {
  const d = await loadDeposits(bid), mine = Object.entries(d.deposits).filter(([, x]) => !x.owed && leftOn(x) > 0); if (!mine.length) return []
  const { data, error } = await allRowsFor(mine.map(([id]) => id), some => supabaseAdmin.from('bookings').select('id, customer_name, status, cancellation_reason, cancelled_at').eq('business_id', bid).in('id', some).order('id'))
  if (error) throw new Error('bookings read failed: ' + error.message)
  return ((data ?? []) as Array<{ id: string; customer_name: string | null; status: string | null; cancellation_reason: string | null; cancelled_at: string | null }>)
    .filter(b => b.status === 'cancelled' && !!b.cancelled_at && Date.parse(b.cancelled_at) >= Date.parse(from) && Date.parse(b.cancelled_at) < Date.parse(to))
    .map(b => ({ id: b.id, name: b.customer_name || 'No name', cents: leftOn(d.deposits[b.id]), at: b.cancelled_at!, no_show: b.cancellation_reason === NO_SHOW_REASON }))
}
