/**
 * POS-1 — what each line of a sale was really sold for: its own discount off, then its share of the
 * discount given on the whole sale. Tax, refunds and reports all need this one figure. Pure.
 */
export interface SoldLine { unit_price: number | string; quantity: number | string; discount_percent?: number | string | null; line_total?: number | string | null }

/** Same order as `items`. The shares add up to the discount exactly: the last line takes the odd cent. */
export function netLines(items: SoldLine[], saleDiscount: number): number[] {
  const own = items.map(i => {
    const priced = (Number(i.unit_price) || 0) * (Number(i.quantity) || 0) * (1 - (Number(i.discount_percent) || 0) / 100)
    return i.line_total == null ? priced : Number(i.line_total) || 0
  })
  const sum = own.reduce((s, n) => s + n, 0)
  const off = Math.min(Math.max(0, Number(saleDiscount) || 0), Math.max(0, sum))
  if (off === 0 || sum <= 0) return own
  let left = Math.round(off * 100)
  const lastWithMoney = own.reduce((k, n, i) => (n > 0 ? i : k), 0)
  return own.map((n, i) => {
    const share = i === lastWithMoney ? left : Math.min(left, Math.round((off * n / sum) * 100))
    left -= share
    return Math.round(n * 100 - share) / 100
  })
}
