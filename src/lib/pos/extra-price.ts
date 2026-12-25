// pos_modifiers keeps an extra's price twice: price_adjustment in dollars (till, kiosk) and price_cents
// (online menu, café app, order check). A writer that set only one left the other at 0, so an extra was
// charged at the till and free online. Every write of an extra's price goes through here.
// If a request sends both, dollars win: that is the field every price editor edits.
export function withBothPrices<T extends Record<string, unknown>>(row: T): T {
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
  if (row.price_adjustment !== undefined) return { ...row, price_cents: Math.round(num(row.price_adjustment) * 100) }
  if (row.price_cents !== undefined) return { ...row, price_adjustment: num(row.price_cents) / 100 }
  return row
}
