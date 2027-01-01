/**
 * What a wholesale line charges when nobody typed a price: the customer's tier off the list price, or the list price. Never the cost: three copies of this used the
 * catalogue cost first, so made-up costs were being charged. No list price = null: the line waits for a person. Pure; the page and the routes use this one.
 */
const TIER: Record<number, number> = { 1: 0.85, 2: 0.78, 3: 0.7 }
const cents = (n: number) => Math.round(n * 100) / 100
export function wholesalePrice(listPrice: unknown, tier: unknown): number | null {
  const list = Number(listPrice)
  return Number.isFinite(list) && list > 0 ? cents(list * (TIER[Number(tier) || 0] ?? 1)) : null
}

/**
 * A saved line that still needs a price. The table does not allow an empty unit_price, so it holds 0 with NO retail_price; every line saved before this has one, and a
 * price somebody types (even 0, for a free sample) writes one. So no older order is caught by it.
 */
export const needsPrice = (l: { unit_price?: unknown; retail_price?: unknown }): boolean => (l.retail_price === null || l.retail_price === undefined) && Number(l.unit_price) === 0
export const typeAPrice = (names: string[]): string => `Type a price for ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''} first. Nothing was sent.`
