/**
 * MS-MONEY (M93d) — a refund made inside Stripe, read back into Aria. Stripe's signed message only says "look again": the refunds themselves are then read from
 * Stripe, so a late, repeated or out-of-order message changes nothing. Each refund has Stripe's own id, which the database takes once. Refunds Aria sent are marked
 * and are written down by refund.ts, not here. Orders and booking deposits: a gift card or top-up refunded in Stripe is not matched. Server only.
 */
import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { processReturn } from '@/lib/pos/return-engine'
import { readBackDeposit } from '@/lib/bookings/deposit-pay'
import { closeOwed, cardMoney, isOver, PAID_COLUMNS, raiseOwed, type PaidOrder } from './owed'
import { changeShop, findPayment, isShopsAccount, refundsOf, wrongMode, type Refunded } from './shop-stripe'

export const REFUND_EVENTS: readonly string[] = ['charge.refunded', 'refund.created', 'refund.updated', 'refund.failed', 'charge.refund.updated']
type Order = PaidOrder & { business_id: string; sale_id: string | null; ready_at: string | null }
const COLS = PAID_COLUMNS + ', business_id, sale_id, ready_at'

export async function refundChanged(event: Stripe.Event): Promise<NextResponse> {
  const x = event.data.object as { payment_intent?: string | { id: string } | null }, pi = typeof x.payment_intent === 'string' ? x.payment_intent : x.payment_intent?.id
  if (!pi) return NextResponse.json({ ok: true })
  if (event.account && wrongMode(event.livemode)) return NextResponse.json({ ok: true, ignored: 'practice payment' })
  try {
    const { data, error } = await supabaseAdmin.from('pos_online_orders').select(COLS).eq('stripe_payment_intent_id', pi).limit(1).maybeSingle()
    if (error) throw new Error('order not read: ' + error.message)
    const o = data as unknown as Order | null
    if (!o) {
      // MS-BOOK — a booking deposit, by the payment it was confirmed with.
      const { data: bk, error: bkErr } = await supabaseAdmin.from('bookings').select('id, business_id').eq('stripe_payment_intent_id', pi).limit(1).maybeSingle()
      if (bkErr) throw new Error('booking not read: ' + bkErr.message)
      const b = bk as { id: string; business_id: string } | null
      if (b && (!event.account || await isShopsAccount(b.business_id, event.account))) return NextResponse.json({ ok: true, result: await readBackDeposit(b.business_id, b.id) })
    }
    if (!o || (event.account && !(await isShopsAccount(o.business_id, event.account)))) return NextResponse.json({ ok: true, ignored: 'no order of this shop’s' })
    return NextResponse.json({ ok: true, result: await readBack(o) })
  } catch (e) { console.error('[read-back] not finished, Stripe will send it again:', (e as Error).message); return NextResponse.json({ error: 'not finished' }, { status: 500 }) }
}

/** What Stripe has sent back for this order, written into Aria. Safe to run at any time. */
export async function readBack(o: Order): Promise<'nothing' | 'part' | 'done' | 'owed'> {
  const bid = o.business_id, pi = o.stripe_payment_intent_id!, f = await findPayment(bid, pi); if (!f) return 'nothing'
  const all = await refundsOf(f), good = all.filter(r => r.live), theirs = good.filter(r => !r.aria), sum = (l: typeof all) => { let n = 0; for (const r of l) n += r.cents; return n }
  const whole = f.pi.amount_received, full = sum(good) >= whole
  for (const r of theirs) await book(o, r, whole, good.length === 1 && r.cents >= whole)
  const { result } = await changeShop<{ reopened: boolean; now: Refunded }>(bid, d => {
    const was: Refunded = d.refunds[pi] ?? { state: 'started', cents: 0, take: 0, n: 0, at: new Date().toISOString() }, next = { ...was, outside: sum(theirs) }
    // All of it was sent from Stripe, or a refund that was finished has since failed. One of Aria's own that is on its way finishes itself.
    const reopened = was.state === 'done' && !full
    if (reopened) Object.assign(next, { state: 'started', cents: 0, take: 0 })
    else if (full && theirs.length === good.length) Object.assign(next, { state: 'done', cents: 0, take: 0 })
    return { doc: !d.refunds[pi] && !all.length ? d : { ...d, refunds: { ...d.refunds, [pi]: next } }, result: { reopened, now: next } }
  })
  const { reopened, now } = result!
  if (now.state === 'done') { await closeOwed(bid, o.id); return 'done' }
  const left = cardMoney(o, { refunds: { [pi]: now } })?.left ?? 0
  if (reopened || (isOver(o.status) && left > 0 && !now.cents)) { await raiseOwed(bid, o, left, reopened ? 'Stripe could not finish the refund, so the customer does not have this money back.' : 'The order was cancelled after it was paid, and the customer does not have all of their money back.'); return 'owed' }
  return good.length ? 'part' : 'nothing'
}

/** Take it off sales, the way a till refund is: a minus sale against the same order. Never more than was paid. */
async function book(o: Order, r: { id: string; cents: number }, whole: number, only: boolean): Promise<void> {
  if (!o.sale_id) return
  const bid = o.business_id, key = 'stripe-' + r.id
  const { data: rows, error } = await allRows<{ total_amount: number; idempotency_key: string | null }>(supabaseAdmin.from('pos_sales').select('id, total_amount, idempotency_key').eq('business_id', bid).eq('original_sale_id', o.sale_id).eq('status', 'refunded').order('id'))
  if (error) throw new Error('refunds not read: ' + error.message)
  if (rows!.some(x => x.idempotency_key === key)) return
  let back = 0
  for (const x of rows!) back += Math.round(Math.abs(Number(x.total_amount)) * 100)
  const left = whole - back, cents = Math.min(r.cents, left); if (cents <= 0) return
  const { data: sale, error: saleErr } = await supabaseAdmin.from('pos_sales').select('id, total_amount, tax_amount, outlet_id, customer_id').eq('id', o.sale_id).eq('business_id', bid).maybeSingle()
  if (saleErr || !sale) throw new Error('sale not read: ' + (saleErr?.message ?? o.sale_id))
  // An order that was called off and refunded whole goes through the refund engine, which also puts unmade goods back on the shelf.
  if (only && isOver(o.status) && !rows!.length) {
    const back = await returnOrder(o, null, 'Refunded in Stripe'); if (back.ok) return
    console.error('[read-back] written as an amount instead:', o.id, back.error)
  }
  const tax = Number(sale.total_amount) > 0 ? Math.round(Number(sale.tax_amount ?? 0) * 100 * cents / Math.round(Number(sale.total_amount) * 100)) : 0
  const { error: e } = await supabaseAdmin.from('pos_sales').insert({ business_id: bid, original_sale_id: o.sale_id, sale_number: `${o.order_number}-R${r.id.slice(-6)}`, payment_method: 'card', outlet_id: sale.outlet_id ?? null, customer_id: sale.customer_id ?? null, total_amount: -cents / 100, subtotal: -cents / 100, tax_amount: -tax / 100, discount_amount: 0, status: 'refunded', notes: 'Refunded in Stripe', idempotency_key: key })
  if (e && e.code !== '23505') throw new Error('refund not written: ' + e.message)
}

/** The whole order back through the refund engine, once for each payment, whoever asks. */
export async function returnOrder(o: Pick<Order, 'business_id' | 'sale_id' | 'status' | 'ready_at' | 'stripe_payment_intent_id'>, userId: string | null, why: string): Promise<{ ok: true; note: string | null } | { ok: false; error: string }> {
  const { data, error } = await supabaseAdmin.from('pos_sale_items').select('id, product_id, product_name, quantity, unit_price').eq('sale_id', o.sale_id!)
  if (error) return { ok: false, error: error.message }
  const made = !!o.ready_at || ['ready', 'completed'].includes(o.status ?? '')
  const lines = ((data ?? []) as Array<{ id: string; product_id: string | null; product_name: string | null; quantity: number; unit_price: number }>).map(i => ({ original_item_id: i.id, product_id: i.product_id, product_name: i.product_name ?? 'Item', quantity: Number(i.quantity) || 0, unit_price: Number(i.unit_price) || 0, condition: made ? 'dispose' as const : 'good' as const, restock: !made })).filter(l => l.quantity > 0)
  if (!lines.length) return { ok: false, error: 'the sale has no items' }
  const b = await processReturn(supabaseAdmin, { business_id: o.business_id, original_sale_id: o.sale_id!, performed_by_user_id: userId, pos_user_id: null, manager_approved_by: null, reason_code: 'other', reason_note: why, refund_method: 'original_payment', customer_id: null, idempotency_key: 'stripe-' + o.stripe_payment_intent_id, lines })
  return b.ok ? { ok: true, note: b.result.warnings?.join(' ') || null } : { ok: false, error: b.error }
}
