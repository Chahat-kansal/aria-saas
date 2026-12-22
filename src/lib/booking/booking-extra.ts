/**
 * STEAL-1 P3 — one optional extra during an online booking, picked by rule from what the venue
 * actually sells at that time of day. PURE. No model call. If nothing fits, nothing is offered.
 */
import { isSoldOut, isStockTracked } from '@/lib/products/availability'

export interface ExtraProduct {
  id: string; name: string; price: number | string | null; category: string | null
  is_active: boolean | null; status?: string | null; track_stock: boolean | null; track_inventory?: boolean | null; stock_quantity: number | null
  age_restricted: boolean | null; is_age_restricted: boolean | null; alcohol_percentage: number | string | null
  is_schedule_drug: boolean | null; requires_script: boolean | null; quality_hold: boolean | null; agent_hidden: boolean | null
}

/** Sold in at least this many sales around that hour, or it is not something people have there. */
export const MIN_SOLD = 5
export const GROUP_SIZE = 4

const SHARING = /\b(platters?|sharing|share|shared|boards?|banquets?|grazing|whole cake)\b/i
const MORNING = /\b(baker(y|ies)|pastr(y|ies)|croissants?|muffins?|sweets?|cakes?)\b/i
const MIDDAY = /\b(starters?|entr[eé]es?|sides?|snacks?|baker(y|ies)|desserts?|cakes?|sweets?)\b/i
const AFTERNOON = /\b(cakes?|desserts?|sweets?|baker(y|ies)|pastr(y|ies))\b/i
const EVENING = /\b(starters?|entr[eé]es?|sides?|desserts?)\b/i

/**
 * ALLERGEN HARD RULE. Many product names carry the claim themselves ("GF brownie", "vegan slice").
 * An item like that is a fine product and a bad thing for a rule to put in front of someone booking.
 */
const DIETARY = /\b(gluten|gf|df|nf|vg|vegan|vegetarian|veggie|dairy|lactose|nuts?|peanuts?|allerg\w*|coeliac|celiac|halal|kosher|keto|paleo|free[- ]from|sugar[- ]free|egg[- ]free|soy[- ]free|organic|healthy)\b|-free\b/i

/** Whether this product may be offered at all. Used to pick, and again when the booking is saved. */
export function extraAllowed(p: ExtraProduct): boolean {
  return p.is_active === true && Number(p.price) > 0 && !!p.name?.trim()
    && !p.age_restricted && !p.is_age_restricted && !(Number(p.alcohol_percentage) > 0)
    && !p.is_schedule_drug && !p.requires_script && !p.quality_hold && !p.agent_hidden
    && !isSoldOut(p) && !(isStockTracked(p) && Number(p.stock_quantity ?? 0) <= 0)
    && !DIETARY.test(p.name + ' ' + (p.category ?? ''))
}

export interface BookingExtra { product_id: string; name: string; price: number; reason: string }

export function pickExtra(input: { products: ExtraProduct[]; sold: Map<string, number>; hour: number; party: number }): BookingExtra | null {
  const { sold, hour, party } = input
  const time = hour < 11 ? { re: MORNING, label: 'mornings' } : hour < 15 ? { re: MIDDAY, label: 'the middle of the day' }
    : hour < 17 ? { re: AFTERNOON, label: 'afternoons' } : { re: EVENING, label: 'evenings' }
  const pool = input.products.filter(p => extraAllowed(p) && (sold.get(p.id) ?? 0) >= MIN_SOLD)
    .sort((a, b) => (sold.get(b.id) ?? 0) - (sold.get(a.id) ?? 0) || a.name.localeCompare(b.name))
  const match = (re: RegExp) => pool.find(p => re.test(p.name + ' ' + (p.category ?? '')))
  const shared = party >= GROUP_SIZE ? match(SHARING) : undefined
  const p = shared ?? match(time.re)
  if (!p) return null
  return {
    product_id: p.id, name: p.name.trim(), price: Number(p.price),
    reason: shared ? 'Made to share, for a group of ' + party : 'Your best seller of its kind in ' + time.label + ' (' + sold.get(p.id) + ' recent sales)',
  }
}

export const extraNote = (e: { name: string; price: number }) =>
  'Guest asked to add: 1 x ' + e.name + ' (menu price A$' + e.price.toFixed(2) + ' when they booked). Not paid.'
