/**
 * POS-1 — what a refund is worth and where it goes. Pure: nothing here reads the database, and nothing
 * the till sends is used as a price.
 */
import { DAY_SKU, addUp, netLines } from '@/lib/pos/sale-lines'
import { codeTender, tenderOf } from '@/lib/pos/tenders'

export interface RefundSaleRow {
  total_amount: number | string | null; tax_amount?: number | string | null; discount_amount?: number | string | null
  payment_method?: string | null; payment_subtype?: string | null; split_cash?: number | string | null; split_card?: number | string | null
  gift_card_amount?: number | string | null; gift_card_code?: string | null
}
export interface RefundItemRow {
  id: string; quantity: number | string | null; returned_quantity?: number | string | null; unit_price: number | string
  discount_percent?: number | string | null; line_total?: number | string | null; product_sku?: string | null
}
const c = (n: unknown) => Math.round((Number(n) || 0) * 100)

export interface RefundWorth { total: number; tax: number; perLine: Record<string, number>; everything: boolean }

/**
 * The share of what the customer PAID (discounts off, cash rounding and surcharge in) for these units.
 * Giving back the last units gives back whatever is left, so refunds add up to the sale exactly.
 */
export function refundWorth(sale: RefundSaleRow, allItems: RefundItemRow[], back: Array<{ id: string; quantity: number }>, refundedBefore: number): RefundWorth {
  // A day surcharge is not something that can be handed back: each item takes its share of it along.
  const items = allItems.filter(i => i.product_sku !== DAY_SKU)
  const paid = Math.max(0, c(sale.total_amount)), left = Math.max(0, paid - Math.abs(c(refundedBefore)))
  const net = netLines(items.map(i => ({ ...i, quantity: i.quantity ?? 0 })), Number(sale.discount_amount) || 0)
  const sum = addUp(net, n => n)
  const units = new Map<string, number>()
  for (const b of back) units.set(b.id, (units.get(b.id) ?? 0) + b.quantity)
  const everything = items.every(i => (Number(i.quantity) || 0) - (Number(i.returned_quantity) || 0) - (units.get(i.id) ?? 0) <= 0)
  const raw = items.map((i, n) => {
    const q = Number(i.quantity) || 0, b = units.get(i.id) ?? 0
    return b > 0 && q > 0 && sum > 0 ? (net[n] * b / q) * (paid / (sum * 100)) * 100 : 0
  })
  const total = everything ? left : Math.min(left, Math.round(addUp(raw, n => n)))
  const rawSum = addUp(raw, n => n)
  const perLine: Record<string, number> = {}
  let give = total
  const used = items.map((i, n) => ({ id: i.id, raw: raw[n] })).filter(l => (units.get(l.id) ?? 0) > 0)
  used.forEach((l, n) => {
    const share = n === used.length - 1 ? give : Math.min(give, rawSum > 0 ? Math.round(total * l.raw / rawSum) : 0)
    give -= share; perLine[l.id] = share / 100
  })
  const tax = paid > 0 ? Math.round(c(sale.tax_amount) * total / paid) / 100 : 0
  return { total: total / 100, tax, perLine, everything }
}

/** Dollars per tender. Keys are the till's own names: cash, card, eftpos, gift_card, preload, … */
export type Tenders = Record<string, number>

export function tendersOf(sale: RefundSaleRow, payments: Array<{ method: string; amount: number | string | null; amount_cents?: number | null }>): Tenders {
  const out: Tenders = {}
  const add = (m: string, cents: number) => { if (cents) out[m] = ((out[m] ? c(out[m]) : 0) + cents) / 100 }
  const total = Math.abs(c(sale.total_amount))
  if (payments.length > 0) for (const p of payments) add(p.method, p.amount != null ? Math.abs(c(p.amount)) : Math.abs(Number(p.amount_cents) || 0))
  else if (tenderOf(sale) === 'split') {
    add(codeTender(sale.gift_card_code), Math.abs(c(sale.gift_card_amount))); add('cash', Math.abs(c(sale.split_cash))); add('card', Math.abs(c(sale.split_card)))
    // MS-BOOK — a split with a part on a trade account says so in its subtype; that part is what the other columns do not explain.
    if (sale.payment_subtype === 'account') { let told = 0; for (const n of Object.values(out)) told += c(n); add('account', Math.max(0, total - told)) }
  } else add(tenderOf(sale), total)
  return out
}

/**
 * Money goes back the way it came. What a gift card or store credit paid goes back there first (it was
 * never cash), then the card, then the drawer. `already` is what earlier refunds of this sale gave back.
 */
export function splitRefund(amount: number, paid: Tenders, already: Tenders, method: string): Tenders {
  if (method !== 'original_payment') return amount > 0 ? { [method]: amount } : {}
  const order = Object.keys(paid).sort((a, b) => rank(a) - rank(b))
  const out: Tenders = {}
  let left = c(amount)
  for (const m of order) {
    const take = Math.min(left, Math.max(0, c(paid[m]) - c(already[m])))
    if (take > 0) { out[m] = take / 100; left -= take }
  }
  // Rounding, or an old sale whose payment lines are missing: the rest follows the main tender.
  if (left > 0) { const m = order[order.length - 1] ?? 'card'; out[m] = (c(out[m]) + left) / 100 }
  return out
}
const rank = (m: string) => ({ gift_card: 0, preload: 1, store_credit: 2, booking_deposit: 2, account: 2, card: 3, eftpos: 3, cash: 9 } as Record<string, number>)[m] ?? 5
