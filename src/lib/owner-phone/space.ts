/** ARIA-PHONE-6 — the three 3D rooms of the phone: the shop, the shelf and the week's sales. Pure: what is shown, never how it is drawn. */
export const ROOMS = ['shop', 'shelf', 'sales'] as const
export type Room = (typeof ROOMS)[number]
export const isRoom = (v: string): v is Room => (ROOMS as readonly string[]).includes(v)

/* ── the shop ── */
export interface BillLine { name: string; qty: number; total: number }
export interface ShopRow {
  id: string; name: string; display_name: string | null; table_number: string | null; seats: number | null; status: string | null; shape: string | null; element_type: string | null
  pos_x: number | null; pos_y: number | null; width: number | null; height: number | null; rotation: number | null; seating_area: string | null; section: string | null
  current_sale_id: string | null; occupied_since: string | null; seated_at: string | null
  /** What is on the table's bill. null = there is no open bill; never a zero. */
  sale_total: number | null
  lines: BillLine[]
}
/** "38 min", "1 h 5 min". Nothing when nobody wrote down when they sat. */
export function satFor(r: Pick<ShopRow, 'occupied_since' | 'seated_at'>, now: number): string | null {
  const at = Date.parse(r.occupied_since ?? r.seated_at ?? ''), m = Math.floor((now - at) / 60_000)
  if (!Number.isFinite(at) || m < 0 || m > 24 * 60) return null
  return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '')
}

/* ── the shelf ── */
export interface ShelfItem { id: string; name: string; group: string | null; stock: number; reorder_at: number; target: number; price: number | null; image: string | null }
/** Out, or at the level the owner set for ordering again. With no level set only an empty shelf counts as low. */
export const isLow = (i: Pick<ShelfItem, 'stock' | 'reorder_at'>) => i.stock <= 0 || (i.reorder_at > 0 && i.stock <= i.reorder_at)
export const DEEP = 5
/** How many stand on the shelf, 0 to 5. With a full level to compare with, it is how full the shelf is; without one, the real count up to five. Something in stock is never shown as none. */
export function standing(i: Pick<ShelfItem, 'stock' | 'reorder_at' | 'target'>): number {
  if (i.stock <= 0) return 0
  const full = i.target > 0 ? i.target : i.reorder_at > 0 ? i.reorder_at * 2 : 0
  return Math.max(1, Math.min(DEEP, full ? Math.ceil((DEEP * i.stock) / full) : Math.floor(i.stock)))
}
export const count = (n: number) => (n <= 0 ? 'None left' : (Number.isInteger(n) ? n.toLocaleString('en-AU') : n.toFixed(1)) + ' left')
export type Shape = 'bottle' | 'can' | 'cup' | 'box' | 'bag' | 'round'
/** The shape a product without a picture gets. Guessed from its name, and only ever a shape. */
export function shapeOf(name: string, group: string | null): Shape {
  const s = (name + ' ' + (group ?? '')).toLowerCase()
  if (/wine|whisk|vodka|gin\b|rum\b|spirit|bottle|juice|water|sauce|oil|syrup|kombucha|champagne|prosecco/.test(s)) return 'bottle'
  if (/\bcan\b|cans|beer|lager|ale\b|cider|cola|soft drink|energy|soda/.test(s)) return 'can'
  if (/coffee|latte|cappuccino|espresso|smoothie|shake|\btea\b|cup|chai|mocha|cortado/.test(s)) return 'cup'
  if (/bean|flour|sugar|chips|bag|rice|grain|granola/.test(s)) return 'bag'
  if (/muffin|scone|cookie|croissant|cake|slice|bread|bun|roll|donut|bagel|bakery/.test(s)) return 'round'
  return 'box'
}
export const MOST = 72
/** What goes on the shelf for a choice of group: the low ones first, then by name. `of` is how many there are, so the page can say when it does not show them all. */
export function onShelf(items: ShelfItem[], group: string | null): { items: ShelfItem[]; of: number } {
  const l = items.filter(i => (group === 'low' ? isLow(i) : group === null || (i.group ?? 'Other') === group)).sort((a, b) => Number(isLow(b)) - Number(isLow(a)) || a.name.localeCompare(b.name))
  return { items: l.slice(0, MOST), of: l.length }
}
export const groupsOf = (items: ShelfItem[]) => [...new Set(items.map(i => i.group ?? 'Other'))].sort((a, b) => Number(a === 'Other') - Number(b === 'Other') || a.localeCompare(b))
/** How the round shelf is laid out: levels from the top, and how many places round each. */
export function drum(n: number) { const levels = n <= 22 ? 2 : n <= 33 ? 3 : 4; return { levels, round: Math.max(11, Math.ceil(n / levels)) } }

/* ── the week ── */
export interface SalesDay { date: string; revenue: number; by_hour: Record<string, number> }
export interface Week { days: SalesDay[]; from: number; to: number; top: number; total: number; best: { date: string; hour: number; value: number } | null }
/** Every day of the week is there, a day without sales as an empty street. Hours run from the first sale of the week to the last. */
export function weekOf(rows: SalesDay[], dates: string[]): Week {
  const by = new Map(rows.map(r => [r.date, r])), days = dates.map(date => by.get(date) ?? { date, revenue: 0, by_hour: {} })
  let from = 24, to = -1, top = 0, best: Week['best'] = null
  for (const d of days) for (const [h, v] of Object.entries(d.by_hour)) if (v > 0) { from = Math.min(from, +h); to = Math.max(to, +h); if (v > top) { top = v; best = { date: d.date, hour: +h, value: v } } }
  return { days, from: to < 0 ? 9 : from, to: to < 0 ? 17 : to, top, total: days.reduce((a, d) => a + d.revenue, 0), best }
}
export const hourName = (h: number) => (h % 12 || 12) + (h % 24 < 12 ? ' am' : ' pm')
export const dayName = (ymd: string, how: 'short' | 'long' = 'long') => new Date(ymd + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: how, timeZone: 'UTC' })
export const dateName = (ymd: string) => new Date(ymd + 'T00:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/* ── what Aria says ── */
export interface Line { text: string; /** The waiting item it is about. */ key?: string }
/** What she can say when she is tapped: only what the phone already knows, and what is waiting first. */
export function herLines(f: { waiting: { key: string; title: string; asked: number }[]; ahead: string | null; next: { text: string; when: string } | null }): Line[] {
  const out: Line[] = f.waiting.slice(0, 2).map(w => ({ key: w.key, text: w.title.replace(/[.\s]+$/, '') + (/[?!]$/.test(w.title) ? '' : '.') + ' Tap me to open it.' }))
  if (f.waiting.length > 2) out.push({ text: 'There are ' + f.waiting.length + ' things waiting for you in all.' })
  if (f.ahead) out.push({ text: f.ahead + '.' })
  if (f.next) out.push({ text: 'Coming up: ' + f.next.text + ', ' + f.next.when + '.' })
  return out.length ? out : [{ text: 'All quiet. Nothing is waiting for you.' }]
}
