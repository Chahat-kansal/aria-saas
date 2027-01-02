import { readAll, allRowsFor, allRows } from '@/lib/pos/read-all'
import type { SupabaseClient } from '@supabase/supabase-js'
import { paidFromNote } from '@/lib/pos/gift-card-money'
import { addUp } from '@/lib/pos/sale-lines'
import { paidByCard } from '@/lib/accounts/ledger'
import { tendersOf, type RefundSaleRow, type Tenders } from '@/lib/pos/refund-math'

/**
 * POS-1 — one count of the register: takings by tender, and the cash that should be in the drawer.
 *
 * Three places worked this out and none agreed. Cash refunds were never taken off (one read a table
 * nothing writes to, one wrote 0), the cash half of a split bill was counted as card, and cash put in or
 * taken out was left out everywhere. Each of those shows an honest cashier as short or over.
 */
export interface TillSaleRow extends RefundSaleRow { id?: string; status: string | null; tip_total?: number | string | null; /** Tips handed over in cash on a split bill. */ cash_tip?: number }
export interface CashMove { type: string; amount: number | string }

export interface TillMoney {
  /** Sales minus refunds, per tender. */
  tenders: Tenders
  cashSales: number; otherSales: number
  refunds: number; cashRefunds: number
  cashTips: number; tips: number
  /** Cash in, minus cash out and drops. */
  cashMoved: number
  /** POS-2 — cash taken towards open bills, less what was taken earlier for bills finished on this register. Not revenue. */
  partCash: number
  /** What the drawer should hold on top of the opening float. */
  cashTakings: number
  expectedCash: number
  saleCount: number; refundCount: number; takings: number
  /** Taken on the card machine for gift cards: money held, so not in the takings, but on the machine's own total. */
  giftCardsByCard?: number
  laybyByCard?: number
  /** M103 — payments on trade accounts taken on the card machine. The goods were counted as sales earlier. */
  accountByCard?: number
}

const OUT = new Set(['cash_out', 'cash_drop', 'float_out'])
const c = (n: unknown) => Math.round((Number(n) || 0) * 100)

export function countTill(openingFloat: number | string | null, sales: TillSaleRow[], moves: CashMove[], partCash = 0): TillMoney {
  const net: Record<string, number> = {}
  let cashSales = 0, other = 0, refunds = 0, cashRefunds = 0, cashTips = 0, tips = 0, saleCount = 0, refundCount = 0
  for (const s of sales) {
    const refund = s.status === 'refunded'
    if (!refund && s.status !== 'completed') continue
    // An old sale rung up as a minus is money going out, whatever its status says.
    const out = refund || c(s.total_amount) < 0
    if (refund) refundCount++; else saleCount++
    for (const [m, dollars] of Object.entries(tendersOf(s, []))) {
      const v = c(dollars)
      net[m] = (net[m] ?? 0) + (out ? -v : v)
      if (out) { refunds += v; if (m === 'cash') cashRefunds += v } else if (m === 'cash') cashSales += v; else other += v
    }
    const tip = refund ? 0 : c(s.tip_total)
    tips += tip
    cashTips += s.payment_method === 'cash' ? tip : c(s.cash_tip)
  }
  const moved = addUp(moves, m => OUT.has(m.type) ? -c(m.amount) : c(m.amount))
  const inDrawer = cashSales - cashRefunds + cashTips + moved + c(partCash)
  const d = (n: number) => n / 100
  return {
    tenders: Object.fromEntries(Object.entries(net).map(([m, v]) => [m, d(v)])),
    cashSales: d(cashSales), otherSales: d(other), refunds: d(refunds), cashRefunds: d(cashRefunds), cashTips: d(cashTips), tips: d(tips),
    cashMoved: d(moved), partCash: d(c(partCash)), cashTakings: d(inDrawer), expectedCash: d(c(openingFloat) + inDrawer),
    saleCount, refundCount, takings: d(cashSales + other - refunds),
  }
}

export interface SessionRow { id: string; opened_at: string | null; closed_at?: string | null; opening_float?: number | string | null }

/** Throws when something cannot be read: a till must not be closed on a figure that is missing half its sales. */
export async function readTillMoney(db: SupabaseClient, businessId: string, session: SessionRow): Promise<TillMoney> {
  const from = session.opened_at ?? new Date(0).toISOString(), to = session.closed_at ?? null
  const PAGE = 1000
  const [sales, moves] = await Promise.all([
    readAll<TillSaleRow>((a, b) => {
      // This register's own sales, and the ones that were saved without a register.
      let q = db.from('pos_sales').select('id, status, total_amount, payment_method, payment_subtype, split_cash, split_card, gift_card_amount, gift_card_code, tip_total, session_id')
        .eq('business_id', businessId).in('status', ['completed', 'refunded']).gte('created_at', from)
        // M62 — a sale made with no signal can arrive after its register was closed. It is still this register's sale; it was left out.
        .or(to ? `session_id.eq.${session.id},and(session_id.is.null,created_at.lte.${to})` : `session_id.eq.${session.id},session_id.is.null`)
      return q.order('id').range(a, b)
    }),
    readAll<CashMove>((a, b) => {
      let q = db.from('pos_cash_movements').select('id, type, amount').eq('business_id', businessId).gte('created_at', from)
      if (to) q = q.lte('created_at', to)
      return q.order('id').range(a, b)
    }),
  ])
  // On a split bill only the payment lines know which tips were cash.
  const tipped = new Map(sales.filter(s => s.payment_method === 'split' && Number(s.tip_total) > 0).map(s => [String(s.id), s]))
  const ids = [...tipped.keys()]
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await allRowsFor(ids.slice(i, i + 100), some => db.from('pos_sale_payments').select('sale_id, tip_amount').eq('method', 'cash').in('sale_id', some).order('id'))
    if (error) throw new Error(error.message)
    for (const l of (data ?? []) as Array<{ sale_id: string; tip_amount: number | null }>) { const s = tipped.get(l.sale_id)!; s.cash_tip = (s.cash_tip ?? 0) + (Number(l.tip_amount) || 0) }
  }
  // POS-2 — layby money taken by card: the card machine has it, the sales do not until the goods are handed over.
  let lay = db.from('pos_audit_log').select('amount, metadata').eq('business_id', businessId).eq('action', 'layby_payment').gte('created_at', from)
  if (to) lay = lay.lte('created_at', to)
  const laybys = await lay.limit(PAGE)
  if (laybys.error) throw new Error(laybys.error.message)
  const laybyByCard = addUp((laybys.data ?? []) as Array<{ amount: number; metadata: { method?: string } | null }>, l => l.metadata?.method === 'card' ? c(l.amount) : 0) / 100
  // M103 — the same for a payment on a trade account. Cash ones are in pos_cash_movements above.
  let acc = db.from('pos_customer_transactions').select('amount_cents, description').eq('business_id', businessId).eq('transaction_type', 'payment').gte('created_at', from)
  if (to) acc = acc.lte('created_at', to)
  const paidIn = await allRows(acc.order('id'))
  if (paidIn.error) throw new Error(paidIn.error.message)
  // POS-2 — money towards an open table or tab is in the drawer when it is handed over, not when the bill is
  // finished. The finished sale counts all of its cash, so what was handed over before comes off again.
  type Part = { sale_id: string; amount: number | null; tip_amount: number | null }
  const worth = (l: Part) => (Number(l.amount) || 0) + (Number(l.tip_amount) || 0)
  let q = db.from('pos_sale_payments').select('sale_id, amount, tip_amount').eq('business_id', businessId).eq('method', 'cash').in('reference', ['part:', 'part:' + session.id]).gte('created_at', from)
  if (to) q = q.lte('created_at', to)
  const taken = await allRows(q.order('id'))
  if (taken.error) throw new Error(taken.error.message)
  let part = addUp((taken.data ?? []) as Part[], worth)
  const split = sales.filter(s => s.payment_method === 'split' && s.status === 'completed').map(s => String(s.id))
  for (let i = 0; i < split.length; i += 100) {
    const { data, error } = await allRowsFor(split.slice(i, i + 100), some => db.from('pos_sale_payments').select('sale_id, amount, tip_amount').eq('method', 'cash').like('reference', 'part:%').in('sale_id', some).order('id'))
    if (error) throw new Error(error.message)
    part -= addUp((data ?? []) as Part[], worth)
  }
  let cards = db.from('gift_card_transactions').select('amount, note').eq('business_id', businessId).in('type', ['issue', 'topup']).gte('created_at', from)
  if (to) cards = cards.lte('created_at', to)
  const { data: sold, error: soldErr } = await allRows(cards.order('id'))
  if (soldErr) throw new Error(soldErr.message)
  const byCard = addUp((sold ?? []) as Array<{ amount: number; note: string | null }>, t => paidFromNote(t.note) === 'card' ? c(t.amount) : 0)
  return { ...countTill(session.opening_float ?? 0, sales, moves, part), giftCardsByCard: byCard / 100, laybyByCard, accountByCard: paidByCard((paidIn.data ?? []) as Array<{ amount_cents: number; description: string | null }>) / 100 }
}
