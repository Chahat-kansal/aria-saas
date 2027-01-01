/**
 * M222 — 18+ goods ordered online: the question before the order, and the record of the hand-over. Pure; shared by the
 * order route, the staff screens and the driver's page.
 *
 * THE BIRTH DATE IS NEVER KEPT. It is read once, compared with today, and dropped: not in the order, not in a log, not in
 * the browser. Neither is anything on the ID.
 */
/** The regulators' reasons for not handing it over (Victoria lists these; New South Wales wants the reason). */
export const REFUSED = {
  under_18: 'Under 18',
  no_id: 'No ID, or not one that counts',
  not_real: 'The ID did not look real or was not theirs',
  drunk: 'Drunk, or close to it',
  nobody: 'Nobody there to take it',
  other: 'Something else',
} as const
export type RefusedWhy = keyof typeof REFUSED
export const REFUSED_KEYS = Object.keys(REFUSED) as RefusedWhy[]
export const isRefusedWhy = (v: unknown): v is RefusedWhy => typeof v === 'string' && v in REFUSED

/** 18 or over on this date, from 'YYYY-MM-DD'. Null when it is not a real date. */
export function is18(birth: unknown, today: string): boolean | null {
  const m = typeof birth === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(birth) : null
  if (!m) return null
  const d = new Date(birth + 'T12:00:00Z')
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== birth || birth! > today || Number(m[1]) < Number(today.slice(0, 4)) - 120) return null
  // Born on 29 February: 18 on 1 March, which is what a text comparison of the dates gives.
  return `${Number(m[1]) + 18}-${m[2]}-${m[3]}` <= today
}

export interface HandOver { result: 'checked' | 'refused'; reason: string | null; at: string; by: string | null }
type Line = { age_restricted?: boolean | null; product_name?: string | null }
/** The 18+ lines on an order. The order route marks them when it is placed. */
export const lines18 = (items: unknown): Line[] => (Array.isArray(items) ? (items as Line[]).filter(i => i?.age_restricted === true) : [])
/** May this order be marked as handed over? Null = yes. */
export function mayComplete(items: unknown, hand: HandOver | null | undefined): string | null {
  const need = lines18(items)
  if (!need.length || hand?.result === 'checked') return null
  const all = (items as unknown[]).length === need.length
  if (hand?.result === 'refused') return all ? 'The 18+ items were refused, so there is nothing to hand over. Cancel the order.' : null
  return 'This order has 18+ items. Check their ID first, then press ID checked or Refused.'
}
/** The last four digits of an Australian address that look like a postcode: Victoria asks for the postcode of a refusal. */
export const postcodeOf = (address: string | null | undefined): string | null => /\b(\d{4})\b(?!.*\b\d{4}\b)/.exec(address ?? '')?.[1] ?? null
export const ID_LINE = { pickup: 'ID will be checked when you collect.', delivery: 'ID will be checked when it is delivered. It is not left at the door.' } as const
