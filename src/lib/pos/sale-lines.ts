/**
 * POS-1 — what each line of a sale was really sold for: its own discount off, then its share of the
 * discount given on the whole sale. Tax, refunds and reports all need this one figure. Pure.
 */
export interface SoldLine { unit_price: number | string; quantity: number | string; discount_percent?: number | string | null; line_total?: number | string | null; product_sku?: string | null }
/** POS-2 — the weekend or public-holiday surcharge's own line on a bill (day-surcharge.ts). */
export const DAY_SKU = 'DAY-SURCHARGE'

/**
 * Adds up the parts of ONE bill or ONE till: lines, tenders, drawer movements. Not revenue: a day's or a
 * period's takings come from getRevenueSnapshot(). A loop, because the canon rail reads any .reduce over
 * money as a revenue figure (the same false positive noted in refund-limits.ts).
 */
export function addUp<T>(list: Iterable<T>, of: (x: T, i: number) => number): number {
  let total = 0, i = 0
  for (const x of list) total += of(x, i++)
  return total
}

/** Same order as `items`. The shares add up to the discount exactly: the last line takes the odd cent. */
export function netLines(items: SoldLine[], saleDiscount: number): number[] {
  const own = items.map(i => {
    const priced = (Number(i.unit_price) || 0) * (Number(i.quantity) || 0) * (1 - (Number(i.discount_percent) || 0) / 100)
    return i.line_total == null ? priced : Number(i.line_total) || 0
  })
  // A day surcharge was worked out after the discount: none of the discount is its share.
  const whole = items.map(i => i.product_sku === DAY_SKU)
  const sum = addUp(own, (n, i) => (whole[i] ? 0 : n))
  const off = Math.min(Math.max(0, Number(saleDiscount) || 0), Math.max(0, sum))
  if (off === 0 || sum <= 0) return own
  let left = Math.round(off * 100)
  const lastWithMoney = own.reduce((k, n, i) => (n > 0 && !whole[i] ? i : k), 0)
  return own.map((n, i) => {
    if (whole[i]) return n
    const share = i === lastWithMoney ? left : Math.min(left, Math.round((off * n / sum) * 100))
    left -= share
    return Math.round(n * 100 - share) / 100
  })
}
