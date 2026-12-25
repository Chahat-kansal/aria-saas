/**
 * An option's price ("oat milk +90c") is stored twice: `price_cents` (online) and `price_adjustment` in dollars
 * (the till). Each editor filled in one, so 31 of Sip's options were free in one place and charged in the other
 * (found 26 Dec 2026). Read a price with optionCents; save one with bothOptionPrices. Pure.
 */
export interface OptionPriceRow { price_cents?: number | string | null; price_adjustment?: number | string | null }

export function optionCents(o: OptionPriceRow): number {
  const cents = Math.round(Number(o.price_cents) || 0)
  return cents !== 0 ? cents : Math.round((Number(o.price_adjustment) || 0) * 100)
}

/** What to store when a screen sends a price, in whichever form it sends it. {} = no price was sent. */
export function bothOptionPrices(body: Record<string, unknown>): { price_cents: number; price_adjustment: number } | Record<string, never> {
  const dollars = body.price_adjustment, sentCents = body.price_cents
  if (dollars === undefined && sentCents === undefined) return {}
  const cents = dollars !== undefined ? Math.round((Number(dollars) || 0) * 100) : Math.round(Number(sentCents) || 0)
  return { price_cents: cents, price_adjustment: cents / 100 }
}
