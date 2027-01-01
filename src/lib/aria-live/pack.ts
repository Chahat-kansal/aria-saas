/**
 * ARIA-LIVE-1 — what the Today screen draws. One shape for the shop's real day and for the practice day, so the
 * character, the crates and the stamp are the same code in both. Pure: no database, no browser.
 */
export interface Supplier { id: string; name: string; has_email: boolean }
export interface StockJob {
  product_id: string; name: string; on_hand: number; per_day: number
  /** What the reorder engine asks for. `step` is one crate on the screen; six crates is the most that can be stacked. */
  suggested: number; step: number; unit_cost: number | null
  supplier: Supplier | null; suppliers: Supplier[]
  /** Set when the sales history is thin. Shown, never hidden. */
  note: string | null
  /** Where the starting amount comes from: the reorder engine, a week of sales, or nothing at all (then she asks instead of suggesting). */
  basis?: 'reorder' | 'week' | 'none'
}
export interface Person { id: string; first: string; note: string; /** Why they cannot take it. */ busy: string | null; /** Hours that week with this shift, when it passes 38. */ over: number | null }
export interface ShiftJob { id: string; title: string; when: string; people: Person[] }
export interface PriceJob { product_id: string; name: string; on_hand: number; per_day: number; price: number; cost: number | null; ends_at: string; why: string }
export interface Day { total: number; typical: number | null; weekday: string; hours: Array<{ h: number; total: number }> }
export interface Memory { id: string; text: string; from: string }
export type SwitchKey = 'signups' | 'delivery' | 'pickup' | 'drafts' | 'receipts' | 'open' | 'tips' | 'birthday' | 'weekly' | 'challenges'
/** What the owner can choose from when nothing is urgent. */
export interface PickItem { id: string; name: string; on_hand: number | null; per_day: number; price?: number }
export interface PickShift { days: Array<{ ymd: string; label: string }>; start: string; end: string; team: number }
export interface Pack {
  practice: boolean
  /** 0 = Sunday, in the shop's own time zone. */
  weekday: number
  stock: StockJob | null; shift: ShiftJob | null; price: PriceJob | null
  /** Decisions waiting on the owner. */
  waiting: number
  /** Parts that could not be read. Said on the screen: "could not check" is not "all fine". */
  unread: Array<'stock' | 'shift' | 'price' | 'waiting'>
}

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const money = (n: number) => '$' + (Number(n) || 0).toFixed(2)

/** Crate size: the suggestion is about four crates, in a round number, so there is room to go up and down. */
export function crateOf(suggested: number, caseSize?: number | null): number {
  const n = Math.max(1, Math.ceil(suggested / 4)), c = Math.round(Number(caseSize) || 0)
  if (c > 1 && c * 6 >= suggested) return c
  for (const r of [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 24, 25, 30, 40, 50, 100]) if (r >= n) return r
  return Math.ceil(n / 50) * 50
}
/** The slider starts on the smallest number of crates that covers the suggestion. */
export const startQty = (j: Pick<StockJob, 'suggested' | 'step'>) => Math.min(6, Math.max(1, Math.ceil(j.suggested / j.step))) * j.step

/** How long an order lasts, in words. null when nothing is known about how fast it sells. */
export function lastsFor(j: Pick<StockJob, 'on_hand' | 'per_day'>, qty: number, weekday: number): { days: number; words: string } | null {
  if (!(j.per_day > 0)) return null
  const days = Math.floor((Math.max(0, j.on_hand) + qty) / j.per_day)
  if (days < 1) return { days, words: 'Would not last the day' }
  if (days < 7) return { days, words: 'Lasts until ' + DAYS[(weekday + days) % 7] }
  if (days < 14) return { days, words: 'Lasts about a week' }
  return { days, words: `Lasts about ${Math.round(days / 7)} weeks` }
}

/** What the owner still makes on each one at this discount. null when the cost was never recorded. */
export function afterDiscount(j: Pick<PriceJob, 'price' | 'cost'>, percent: number): { price: number; keep: number | null } {
  const price = Math.round(j.price * (100 - percent)) / 100
  return { price, keep: j.cost != null && j.cost > 0 ? Math.round((price - j.cost) * 100) / 100 : null }
}

/** The day the demo showed, for a shop with nothing waiting and for a first look. Nothing in it is saved or sent. */
export const PRACTICE: Pack = {
  practice: true, weekday: 5, waiting: 0, unread: [],
  stock: { product_id: 'p1', name: 'Oat milk', on_hand: 4, per_day: 5, suggested: 24, step: 6, unit_cost: 3.1, supplier: { id: 's1', name: 'Dairy supplier', has_email: true }, suppliers: [], note: null },
  shift: { id: 'x1', title: 'Leo can’t work tomorrow', when: 'Saturday, 9 am to 2 pm', people: [
    { id: 'h1', first: 'Priya', note: 'Free all day', busy: null, over: null }, { id: 'h2', first: 'Sam', note: 'On 38 hours', busy: null, over: 43 }, { id: 'h3', first: 'Maya', note: 'Opens at 6:30', busy: 'Maya is already opening. Too long a day.', over: null }] },
  price: { product_id: 'p2', name: 'Croissant', on_hand: 9, per_day: 13, price: 5.5, cost: 2.1, ends_at: '', why: '9 left at 2 pm' },
}
export const PRACTICE_DAY: Day = { total: 1284, typical: 1188, weekday: 'Friday', hours: [[7, 88], [8, 196], [9, 214], [10, 172], [11, 240], [12, 226], [13, 148]].map(([h, total]) => ({ h, total })) }
export const PRACTICE_MEMORY: Memory[] = [['Fridays need a third person after 11', 'From your last eight Fridays of sales.'], ['No deliveries before 6:30 am', 'From your note on the roster.'], ['Maya knows the big coffee machine', 'You told me when she started.'], ['Never discount the sourdough', 'You said no twice, so I stopped asking.'], ['The landlord wants rent on the 3rd', 'From the bill you photographed.']].map(([text, from], i) => ({ id: 'm' + i, text, from }))
