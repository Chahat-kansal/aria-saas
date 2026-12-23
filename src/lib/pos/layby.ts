/**
 * POS-2 — money on a layby. Every payment is a row that is only ever added (pos_audit_log, id = the payment's own
 * id), so the same press twice is one payment and the history cannot be rewritten; paid_cents follows from it.
 * Cash also goes through the drawer (pos_cash_movements), so the count at close is right on the day it is taken.
 * It is not a sale until the goods are handed over: then it is one ordinary sale, paid by "layby".
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { createSale } from '@/lib/pos/create-sale'
import { BillRefused, idFrom, isUuid } from '@/lib/pos/open-bills'
import { addUp } from '@/lib/pos/sale-lines'

export const LAYBY_PAYMENT = 'layby_payment', LAYBY_REFUND = 'layby_refund'
type Row = Record<string, unknown>
export interface Layby { id: string; business_id: string; customer_id: string; deposit_cents: number; paid_cents: number | null; total_cents: number; status: string; items: Array<{ product_id?: string; product_name?: string; qty?: number; unit_price?: number }> | null; notes: string | null; due_date: string | null; created_at: string }
export interface LaybyPayment { id: string; kind: 'deposit' | 'payment' | 'given_back'; method: string; amount_cents: number; at: string }
const db = () => supabaseAdmin as unknown as SupabaseClient
const must = <T,>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data }
const once = (r: { error: { message: string; code?: string } | null }) => { if (r.error && r.error.code !== '23505') throw new Error(r.error.message); return !r.error }
const dollars = (cents: number) => 'A$' + (cents / 100).toFixed(2)

export async function readLayby(biz: string, id: string): Promise<Layby> {
  const l = isUuid(id) ? must(await db().from('pos_laybys').select('*').eq('id', id).eq('business_id', biz).maybeSingle()) as Layby | null : null
  if (!l) throw new BillRefused('This layby was not found.', 404)
  return l
}
async function rows(biz: string, id: string): Promise<Array<{ id: string; action: string; amount: number; created_at: string; metadata: Row | null }>> {
  return must(await db().from('pos_audit_log').select('id, action, amount, created_at, metadata').eq('business_id', biz).in('action', [LAYBY_PAYMENT, LAYBY_REFUND]).contains('metadata', { layby_id: id }).order('created_at', { ascending: true }).limit(500)) as never
}
export async function paymentsOf(biz: string, id: string): Promise<LaybyPayment[]> {
  return (await rows(biz, id)).map(r => ({ id: r.id, kind: r.action === LAYBY_REFUND || Number(r.amount) < 0 ? 'given_back' : r.metadata?.deposit ? 'deposit' : 'payment', method: String(r.metadata?.method ?? ''), amount_cents: Math.round(Math.abs(Number(r.amount)) * 100), at: r.created_at }))
}
/** A row in the history and, for cash, the drawer. Both ids come from the payment, so a repeat adds nothing. */
async function record(biz: string, p: { id: string; layby: string; action: string; method: string; cents: number; user: string; meta?: Row }) {
  const fresh = once(await db().from('pos_audit_log').insert({ id: p.id, business_id: biz, action: p.action, amount: p.cents / 100, performed_by: p.user, created_at: new Date().toISOString(), metadata: { layby_id: p.layby, method: p.method, ...p.meta } }))
  if (p.method === 'cash' && p.cents !== 0) {
    const out = p.action === LAYBY_REFUND || p.cents < 0
    once(await db().from('pos_cash_movements').insert({ id: idFrom('layby-cash', p.id), business_id: biz, type: out ? 'cash_out' : 'cash_in', amount: Math.abs(p.cents) / 100, note: out ? 'Layby money given back' : 'Layby payment', created_at: new Date().toISOString() }))
  }
  return fresh
}

export async function takeDeposit(biz: string, l: Layby, method: 'cash' | 'card', user: string) {
  if (l.deposit_cents > 0) await record(biz, { id: idFrom('layby-deposit', l.id), layby: l.id, action: LAYBY_PAYMENT, method, cents: l.deposit_cents, user, meta: { deposit: true, before: 0 } })
}

export async function payLayby(biz: string, o: { layby_id: string; payment_id: string; method: 'cash' | 'card'; amount_cents: number; user: string }): Promise<Layby> {
  if (!isUuid(o.payment_id) || !(o.amount_cents > 0) || !Number.isInteger(o.amount_cents)) throw new BillRefused('Enter an amount.', 400)
  const l = await readLayby(biz, o.layby_id)
  let all = await rows(biz, l.id)
  const known = all.some(r => r.id === o.payment_id)
  if (!known) {
    if (l.status !== 'active') throw new BillRefused('This layby is already finished or cancelled.', 409)
    const left = l.total_cents - (l.paid_cents ?? 0)
    if (o.amount_cents > left) throw new BillRefused(`${dollars(Math.max(0, left))} is left on this layby.`)
  }
  await record(biz, { id: o.payment_id, layby: l.id, action: LAYBY_PAYMENT, method: o.method, cents: o.amount_cents, user: o.user, meta: { before: l.paid_cents ?? 0 } })
  all = await rows(biz, l.id)
  // Payments made before this history existed are in the first row's `before`.
  const paid = (Number(all[0]?.metadata?.before) || 0) + Math.round(addUp(all, r => Number(r.amount)) * 100)
  if (paid > l.total_cents || all.some(r => r.id === idFrom('layby-back', o.payment_id))) {
    await record(biz, { id: idFrom('layby-back', o.payment_id), layby: l.id, action: LAYBY_PAYMENT, method: o.method, cents: -o.amount_cents, user: o.user, meta: { why: 'more than was left' } })
    throw new BillRefused('Another till took a payment at the same moment and this one is more than was left. Give it back to the customer.', 409)
  }
  // Only ever up: a slower request cannot put an older figure back.
  must(await db().from('pos_laybys').update({ paid_cents: paid }).eq('id', l.id).eq('business_id', biz).lt('paid_cents', paid).select('id'))
  return readLayby(biz, l.id)
}

/** The goods go to the customer: one ordinary sale. Made first and once, then the layby is closed. */
export async function finishLayby(session: SupabaseClient, biz: string, id: string, user: string): Promise<{ layby: Layby; sale_id: string }> {
  const l = await readLayby(biz, id)
  if (l.status === 'cancelled') throw new BillRefused('This layby was cancelled.', 409)
  if ((l.paid_cents ?? 0) < l.total_cents) throw new BillRefused('Layby not fully paid yet', 400)
  const items = (Array.isArray(l.items) ? l.items : []).filter(i => Number(i.qty) > 0), sum = addUp(items, i => Number(i.unit_price ?? 0) * Number(i.qty)), total = l.total_cents / 100
  const made = await createSale(session as never, {
    businessId: biz, userId: user, customerId: l.customer_id, paymentMethod: 'layby', subtotal: Math.max(sum, total), discountAmount: Math.max(0, Math.round((sum - total) * 100) / 100), taxAmount: Math.round((total - total / 1.1) * 100) / 100, totalAmount: total,
    notes: 'Layby completed', idempotencyKey: 'layby-' + l.id, skipKds: true, setAside: true,
    items: items.length > 0 ? items.map((i, n) => ({ product_id: i.product_id ?? 'custom-' + n, product_name: i.product_name ?? 'Item', quantity: Number(i.qty), unit_price: Number(i.unit_price ?? 0), line_total: Math.round(Number(i.unit_price ?? 0) * Number(i.qty) * 100) / 100 }))
      : [{ product_id: 'custom-0', product_name: 'Layby', quantity: 1, unit_price: total, line_total: total }],
  })
  if (made.error || !made.sale) throw new BillRefused(made.error ?? 'Could not create sale from layby', made.status || 500)
  must(await db().from('pos_laybys').update({ status: 'completed', completed_at: new Date().toISOString(), notes: [l.notes, 'Converted to sale ' + (made.sale.sale_number ?? '')].filter(Boolean).join(' · ') }).eq('id', l.id).eq('business_id', biz).eq('status', 'active').select('id'))
  return { layby: await readLayby(biz, l.id), sale_id: String(made.sale.id) }
}

export async function cancelLayby(biz: string, o: { layby_id: string; give_back_cents: number; method: 'cash' | 'card'; user: string }): Promise<{ layby: Layby; kept_cents: number }> {
  const l = await readLayby(biz, o.layby_id), paid = l.paid_cents ?? 0
  if (l.status === 'completed') throw new BillRefused('This layby is finished. Refund the sale instead.', 409)
  if (!Number.isInteger(o.give_back_cents) || o.give_back_cents < 0 || o.give_back_cents > paid) throw new BillRefused(`Between A$0.00 and ${dollars(paid)} can be given back.`, 400)
  if (l.status === 'active') {
    const mine = must(await db().from('pos_laybys').update({ status: 'cancelled' }).eq('id', l.id).eq('business_id', biz).eq('status', 'active').eq('paid_cents', paid).select('id')) as Row[]
    if (mine.length === 0) throw new BillRefused('This layby was changed just now. Look again.', 409)
  }
  await record(biz, { id: idFrom('layby-cancel', l.id), layby: l.id, action: LAYBY_REFUND, method: o.method, cents: o.give_back_cents, user: o.user, meta: { paid_cents: paid, kept_cents: paid - o.give_back_cents } })
  return { layby: await readLayby(biz, l.id), kept_cents: paid - o.give_back_cents }
}
