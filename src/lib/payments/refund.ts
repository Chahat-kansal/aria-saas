/**
 * MS-MONEY (M93d) — the owner sends an online card payment back: an order, a gift card or a balance top-up. The money goes back from the account that took it, which
 * for payments before the shop connected its own Stripe is Aria's. What the customer could still spend is taken away BEFORE the money moves, so it cannot be used
 * twice; if Stripe then says no, it is put back. Pressing again never sends the money twice. Owner only (the route checks). Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { idFrom, ONLINE_NOTE } from '@/lib/cx/gifts'
import { refundPreload, spendPreload } from '@/lib/loyalty/preload'
import { enforceRefundLimit } from '@/lib/pos/refund-limits'
import { resolveMembership } from '@/lib/access/membership'
import { dollars } from '@/lib/money/made'
import { cardMoney, closeOwed, isOver, PAID_COLUMNS, raiseOwed, type PaidOrder } from './owed'
import { readBack, returnOrder } from './read-back'
import { changeShop, findPayment, loadShop, refundsOf, sendBack, type Found, type Refunded } from './shop-stripe'

export type RefundKind = 'order' | 'gift' | 'topup'
export interface OnlinePayment { kind: RefundKind; id: string; what: string; amount: number; at: string; refunded: number | null }
export type RefundResult = { ok: true; amount: number; note: string | null } | { ok: false; error: string; status: number }
const no = (error: string, status = 409): RefundResult => ({ ok: false, error, status })
const cents = (n: unknown) => Math.round(Number(n) * 100)
const DAYS = 90
const piIn = (note: unknown) => /\bpi_[A-Za-z0-9_]+/.exec(String(note ?? ''))?.[0] ?? null

/** Card payments taken online in the last 90 days, newest first. */
export async function onlinePayments(bid: string, now = new Date()): Promise<OnlinePayment[]> {
  const since = new Date(now.getTime() - DAYS * 86_400_000).toISOString()
  const [orders, gifts, loads, shop] = await Promise.all([
    allRows<{ id: string; order_number: string; customer_name: string | null; total: number; paid_at: string; stripe_payment_intent_id: string }>(supabaseAdmin.from('pos_online_orders').select('id, order_number, customer_name, total, paid_at, stripe_payment_intent_id').eq('business_id', bid).eq('stripe_payment_status', 'succeeded').not('stripe_payment_intent_id', 'is', null).gte('paid_at', since).order('id')),
    allRows<{ id: string; amount: number; note: string | null; created_at: string }>(supabaseAdmin.from('gift_card_transactions').select('id, amount, note, created_at').eq('business_id', bid).eq('type', 'issue').like('note', ONLINE_NOTE + '%').gte('created_at', since).order('id')),
    allRows<{ id: string; amount: number; stripe_payment_intent_id: string; created_at: string }>(supabaseAdmin.from('loyalty_preload_ledger').select('id, amount, stripe_payment_intent_id, created_at').eq('business_id', bid).eq('entry_type', 'load').not('stripe_payment_intent_id', 'is', null).gte('created_at', since).order('id')),
    loadShop(bid),
  ])
  for (const r of [orders, gifts, loads]) if (r.error) throw new Error('online payments not read: ' + r.error.message)
  const back = (pi: string | null) => { const r = pi ? shop.refunds[pi] : undefined; return r?.state === 'done' ? (r.cents + (r.outside ?? 0)) / 100 : null }
  return [
    ...(orders.data ?? []).map(o => ({ kind: 'order' as const, id: o.id, what: `Order ${o.order_number}${o.customer_name ? ', ' + o.customer_name : ''}`, amount: Number(o.total), at: o.paid_at, refunded: back(o.stripe_payment_intent_id) })),
    ...(gifts.data ?? []).filter(g => piIn(g.note)).map(g => ({ kind: 'gift' as const, id: g.id, what: 'Gift card', amount: Number(g.amount), at: g.created_at, refunded: back(piIn(g.note)) })),
    ...(loads.data ?? []).map(l => ({ kind: 'topup' as const, id: l.id, what: 'Balance top-up', amount: Number(l.amount), at: l.created_at, refunded: back(l.stripe_payment_intent_id) })),
  ].sort((a, b) => b.at.localeCompare(a.at))
}

/** The first press writes down what will be sent and taken; any later press carries on with exactly that. */
const begin = async (bid: string, pi: string, plan: { cents: number; take: number }, now: Date) => (await changeShop<Refunded>(bid, d => {
  const had = d.refunds[pi]; if (had && (had.state === 'done' || had.cents > 0)) return { doc: d, result: had }
  const r: Refunded = { ...had, state: 'started', ...plan, n: (had?.n ?? 0) + 1, at: now.toISOString() }
  return { doc: { ...d, refunds: { ...Object.fromEntries(Object.entries(d.refunds).slice(-1000)), [pi]: r } }, result: r }
})).result!
const set = (bid: string, pi: string, patch: Partial<Refunded>) => changeShop(bid, d => ({ doc: { ...d, refunds: { ...d.refunds, [pi]: { ...d.refunds[pi]!, ...patch } } } }))
/** Stripe said no, as opposed to not answering: only then is it safe to give the value back. */
const refused = (e: unknown) => ['StripeInvalidRequestError', 'StripeCardError', 'StripePermissionError'].includes((e as { type?: string })?.type ?? '')
const LOST = 'Aria cannot see this payment any more. Refund it in your own Stripe account.'
const UNSURE = 'Stripe did not answer, so Aria does not know if the money went back. Press refund again: it can never be sent twice.'

async function money(bid: string, f: Found, r: Refunded, putBack: () => Promise<void>): Promise<RefundResult | null> {
  try { await sendBack(f, r.cents, `${f.pi.id}:${r.n}`) } catch (e) {
    console.error('[refund] not sent:', f.pi.id, (e as Error).message)
    if (!refused(e)) return no(UNSURE, 502)
    await putBack(); await set(bid, f.pi.id, { cents: 0, take: 0 })
    return no('Stripe refused this refund, so nothing was changed. Look at the payment in Stripe: the balance there may be too low.')
  }
  return null
}

export async function refundOnline(bid: string, kind: RefundKind, id: string, userId: string, now = new Date()): Promise<RefundResult> {
  return kind === 'order' ? refundOrder(bid, id, userId, now) : kind === 'gift' ? refundGift(bid, id, now) : refundTopUp(bid, id, now)
}
const DONE = no('This payment was already refunded.')
async function paidAt(bid: string, pi: string): Promise<Found | RefundResult> {
  const f = await findPayment(bid, pi); if (!f) return no(LOST)
  return f.pi.status === 'succeeded' && f.pi.currency === 'aud' ? f : no('Stripe says this payment was never completed, so there is nothing to refund.')
}

async function refundOrder(bid: string, id: string, userId: string, now: Date): Promise<RefundResult> {
  const { data, error } = await supabaseAdmin.from('pos_online_orders').select(PAID_COLUMNS + ', business_id, sale_id, ready_at').eq('id', id).eq('business_id', bid).maybeSingle()
  if (error) throw new Error('order read failed: ' + error.message)
  const o = data as unknown as Parameters<typeof readBack>[0] | null
  if (!o) return no('Not found', 404)
  if (!o.stripe_payment_intent_id || o.stripe_payment_status !== 'succeeded') return no('This order was not paid by card online.')
  const pi = o.stripe_payment_intent_id, was = (await loadShop(bid)).refunds[pi]; if (was?.state === 'done') { await closeOwed(bid, id); return DONE }
  const f = await paidAt(bid, pi); if ('ok' in f) return f
  let left = was?.cents ?? 0
  if (!left) {
    const { data: items, error: itemsErr } = o.sale_id ? await supabaseAdmin.from('pos_sale_items').select('returned_quantity').eq('sale_id', o.sale_id) : { data: [], error: null }
    if (itemsErr) throw new Error('order items read failed: ' + itemsErr.message)
    if ((items ?? []).some(i => Number(i.returned_quantity) > 0)) return no('Part of this order was already refunded at the till. Refund the rest in your own Stripe account.')
    // Stripe says what has already gone back, so only the rest is sent.
    left = f.pi.amount_received - (await refundsOf(f)).filter(r => r.live).reduce((n, r) => n + r.cents, 0)
    if (left <= 0) { await readBack(o); return DONE }
  }
  const r = await begin(bid, pi, { cents: left, take: 0 }, now); if (r.state === 'done') return DONE
  const bad = await money(bid, f, r, async () => {}); if (bad) return bad
  // The money is back with the customer. The books follow, the same way the till writes a refund, and once only.
  let note: string | null = 'The money went back. This order had no sale in Aria to take it off.'
  if (o.sale_id) {
    const book = await returnOrder(o, userId, 'Online card payment refunded')
    if (!book.ok) console.error('[refund] money is back, sale not changed:', o.sale_id, book.error)
    note = book.ok ? book.note : 'The money went back, but your sales still count this order. Refund the sale in Sales history too, without giving cash.'
  }
  if (o.status !== 'completed' && !isOver(o.status)) {
    const { error: e } = await supabaseAdmin.from('pos_online_orders').update({ status: 'cancelled', updated_at: now.toISOString() }).eq('id', id).eq('business_id', bid)
    if (e) { console.error('[refund] order not cancelled:', e.message); note = 'The money went back, but the order is still open. Cancel it in Online orders.' }
  }
  await set(bid, pi, { state: 'done' }); await closeOwed(bid, id)
  return { ok: true, amount: r.cents / 100, note }
}

export interface RejectMoney { state: 'refunded' | 'owed'; cents: number; says: string }
/**
 * After an order is rejected or cancelled. `refund` is true only when a person pressed "Reject and refund". Any other way of calling an order off, a refund that
 * fails, or one over the shop's own refund limit, leaves it as owed, in front of the owner. Null: no card money was in it.
 */
export async function moneyAfterReject(bid: string, id: string, userId: string, o: { refund: boolean; managerToken?: string | null }): Promise<RejectMoney | null> {
  const { data, error } = await supabaseAdmin.from('pos_online_orders').select(PAID_COLUMNS).eq('id', id).eq('business_id', bid).maybeSingle()
  if (error) throw new Error('order read failed: ' + error.message)
  const order = data as unknown as PaidOrder | null, m = order && cardMoney(order, await loadShop(bid)); if (!order || !m?.owed) return null
  const owe = async (why: string): Promise<RejectMoney> => { await raiseOwed(bid, order, m.owed, why); return { state: 'owed', cents: m.owed, says: `The order is off. The refund is still owed: ${why}` } }
  if (!o.refund) return owe('Nobody has sent the money back yet.')
  if (!(await resolveMembership(userId, bid))?.is_owner) return owe('The owner has to send it.')
  const gate = await enforceRefundLimit(supabaseAdmin, { businessId: bid, amount: m.owed / 100, managerToken: o.managerToken })
  if (!gate.ok) return owe('It is over your shop’s refund limit, so the owner has to send it.')
  const r = await refundOrder(bid, id, userId, new Date()).catch((e: Error): RefundResult => { console.error('[refund] after reject:', e.message); return no('Aria could not finish it. Press refund again: it can never be sent twice.', 500) })
  if (!r.ok && r !== DONE) return owe(r.error)
  return { state: 'refunded', cents: r.ok ? cents(r.amount) : m.owed, says: `The order is off and ${dollars(r.ok ? r.amount : m.owed / 100)} is on its way back to their card.${r.ok && r.note ? ' ' + r.note : ''}` }
}

async function refundGift(bid: string, ledgerId: string, now: Date): Promise<RefundResult> {
  const { data, error } = await supabaseAdmin.from('gift_card_transactions').select('gift_card_id, note').eq('id', ledgerId).eq('business_id', bid).eq('type', 'issue').maybeSingle()
  if (error) throw new Error('gift card read failed: ' + error.message)
  const row = data as { gift_card_id: string; note: string | null } | null, pi = piIn(row?.note); if (!row || !pi) return no('Not found', 404)
  const was = (await loadShop(bid)).refunds[pi]; if (was?.state === 'done') return DONE
  const f = await paidAt(bid, pi); if ('ok' in f) return f
  const card = async () => { const c = await supabaseAdmin.from('pos_gift_cards').select('balance, is_active').eq('id', row.gift_card_id).eq('business_id', bid).maybeSingle(); if (c.error) throw new Error('gift card read failed: ' + c.error.message); return c.data as { balance: number | null; is_active: boolean | null } | null }
  const c = await card(); if (!c) return no('Not found', 404)
  const left = Math.min(cents(c.balance ?? 0), f.pi.amount_received)
  if (!was?.cents && (left <= 0 || c.is_active === false)) return no('There is nothing left on this card to refund.')
  const r = await begin(bid, pi, { cents: left, take: left }, now); if (r.state === 'done') return DONE
  const seen = { id: idFrom(`gift-refund:${pi}:${r.n}`), business_id: bid, gift_card_id: row.gift_card_id, type: 'void' }
  const { data: taken, error: takenErr } = await supabaseAdmin.from('gift_card_transactions').select('id').eq('id', seen.id).eq('business_id', bid).maybeSingle()
  if (takenErr) throw new Error('gift card read failed: ' + takenErr.message)
  if (!taken) {
    // Only if nobody has spent from it since it was read.
    const at = cents(c.balance ?? 0), after = (at - r.take) / 100
    if (at < r.take) { await set(bid, pi, { cents: 0, take: 0 }); return no('This card was used just now. Look again and refund what is left.') }
    const { data: done, error: e } = await supabaseAdmin.from('pos_gift_cards').update({ balance: after, ...(after <= 0 ? { is_active: false, voided_at: now.toISOString(), void_reason: 'Refunded to the buyer’s card' } : {}) }).eq('id', row.gift_card_id).eq('business_id', bid).eq('balance', c.balance!).select('id')
    if (e) throw new Error('gift card not changed: ' + e.message)
    if (!(done ?? []).length) { await set(bid, pi, { cents: 0, take: 0 }); return no('This card was used just now. Look again and refund what is left.') }
    const { error: le } = await supabaseAdmin.from('gift_card_transactions').insert({ ...seen, amount: r.take / 100, balance_after: after, note: 'Refunded to the buyer’s card' })
    if (le && le.code !== '23505') { const { error: undo } = await supabaseAdmin.from('pos_gift_cards').update({ balance: c.balance, is_active: true, voided_at: null, void_reason: null }).eq('id', row.gift_card_id).eq('business_id', bid).eq('balance', after); if (undo) console.error('[refund] gift card not put back:', row.gift_card_id, undo.message); throw new Error('gift card ledger not saved: ' + le.message) }
  }
  const bad = await money(bid, f, r, async () => {
    const now2 = await card(), back = (cents(now2?.balance ?? 0) + r.take) / 100
    const { data: ok, error: e } = await supabaseAdmin.from('pos_gift_cards').update({ balance: back, is_active: true, voided_at: null, void_reason: null }).eq('id', row.gift_card_id).eq('business_id', bid).eq('balance', now2?.balance ?? 0).select('id')
    if (e || !(ok ?? []).length) throw new Error('gift card balance not put back for ' + row.gift_card_id)
    const { error: le } = await supabaseAdmin.from('gift_card_transactions').insert({ business_id: bid, gift_card_id: row.gift_card_id, type: 'topup', amount: r.take / 100, balance_after: back, note: 'Refund did not go through' })
    if (le) console.error('[refund] gift card ledger:', le.message)
  })
  if (bad) return bad
  await set(bid, pi, { state: 'done' })
  return { ok: true, amount: r.cents / 100, note: r.cents < f.pi.amount_received ? 'Part of this card was already spent, so what was left went back.' : null }
}

async function refundTopUp(bid: string, ledgerId: string, now: Date): Promise<RefundResult> {
  const { data, error } = await supabaseAdmin.from('loyalty_preload_ledger').select('customer_id, amount, stripe_payment_intent_id').eq('id', ledgerId).eq('business_id', bid).eq('entry_type', 'load').maybeSingle()
  if (error) throw new Error('top-up read failed: ' + error.message)
  const row = data as { customer_id: string; amount: number; stripe_payment_intent_id: string | null } | null, pi = row?.stripe_payment_intent_id; if (!row || !pi) return no('Not found', 404)
  const was = (await loadShop(bid)).refunds[pi]; if (was?.state === 'done') return DONE
  const f = await paidAt(bid, pi); if ('ok' in f) return f
  const [bon, acct] = await Promise.all([
    supabaseAdmin.from('loyalty_preload_ledger').select('amount').eq('business_id', bid).eq('stripe_payment_intent_id', pi).eq('entry_type', 'bonus').maybeSingle(),
    supabaseAdmin.from('loyalty_preload_accounts').select('balance').eq('business_id', bid).eq('customer_id', row.customer_id).maybeSingle(),
  ])
  if (bon.error || acct.error) throw new Error('balance read failed: ' + (bon.error ?? acct.error)!.message)
  // The free bonus goes with the top-up it came from; the customer gets back their own money that is still there.
  const bonus = cents((bon.data as { amount?: number } | null)?.amount ?? 0), have = cents((acct.data as { balance?: number } | null)?.balance ?? 0)
  const left = Math.min(have - bonus, f.pi.amount_received)
  if (!was?.cents && left <= 0) return no('This top-up has already been spent, so there is nothing left to refund.')
  const r = await begin(bid, pi, { cents: left, take: left + bonus }, now); if (r.state === 'done') return DONE
  // The balance is taken by the database in one step, never below zero, and once for this refund.
  const mark = idFrom(`topup-refund:${pi}:${r.n}`)
  try { await spendPreload(bid, row.customer_id, r.take / 100, mark) } catch (e) {
    if (!/insufficient/i.test((e as Error).message)) throw e
    await set(bid, pi, { cents: 0, take: 0 }); return no('This balance was used just now. Look again and refund what is left.')
  }
  const { error: noteErr } = await supabaseAdmin.from('loyalty_preload_ledger').update({ note: 'Refunded to card' }).eq('business_id', bid).eq('sale_id', mark)
  if (noteErr) console.error('[refund] top-up note:', noteErr.message)
  const bad = await money(bid, f, r, async () => { await refundPreload(bid, row.customer_id, r.take / 100, `undo:${pi}:${r.n}`, 'Refund did not go through') })
  if (bad) return bad
  await set(bid, pi, { state: 'done' })
  return { ok: true, amount: r.cents / 100, note: r.cents < f.pi.amount_received ? `Part of the top-up was already spent, so ${dollars(r.cents / 100)} went back.` : null }
}
