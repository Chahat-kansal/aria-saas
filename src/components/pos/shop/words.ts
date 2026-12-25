/** Words and choices the shop pages share, kept apart from the drawings. */
const KINDS: Array<[kind: string, words: RegExp]> = [
  ['can', /\b(beer|ale|lager|cider|soda|cola|sparkling|water|juice|kombucha|energy|can|tonic|4.?pack|6.?pack)\b/i],
  ['bottle', /\b(wine|blanc|shiraz|pinot|merlot|ros[eé]|cabernet|champagne|prosecco|gin|vodka|rum|whisk|tequila|spirit|liqueur|bottle|\d{3} ?ml|oil|sauce|syrup)/i],
  ['bag', /\b(beans?|flour|sugar|rice|chips|crisps|nuts|bag|\d+ ?kg|gift)\b/i],
  ['cup', /\b(coffee|white|latte|cappu\w*|espresso|mocha|black|chai|tea|chocolate|macchiato|piccolo|matcha|drip|cold brew)\b/i],
  ['pastry', /\b(croissant|pastry|danish|scroll|tart|pie|cookie|biscuit|muffin|slice|donut|doughnut|scone|brownie)/i],
  ['loaf', /\b(bread|loaf|sourdough|toast|roll|bagel|sandwich|burger|wrap|panini|banh|avocado|cake)\b/i],
  ['jar', /\b(jam|honey|granola|olives?|yogh?urt|butter|jar|pickle|relish|candle|salad|bowl|soup)\b/i],
]
export const kindOf = (name: string, category?: string | null) => (KINDS.find(k => k[1].test(name)) ?? KINDS.find(k => k[1].test(category ?? '')))?.[0] ?? 'box'

/** What the ticket says about stock, and whether it needs a look. */
export function stockWords(p: { track_stock: boolean; stock_quantity: number | null; low_stock_threshold: number | null; status?: string | null; is_active: boolean }): [words: string, look: boolean] {
  if (!p.is_active) return ['Inactive', false]
  if (p.status === 'sold_out') return ['Sold out', true]
  if (!p.track_stock) return ['Not counted', false]
  const n = p.stock_quantity ?? 0, low = p.low_stock_threshold != null && n <= p.low_stock_threshold
  return n <= 0 ? ['None left', true] : [low ? `${n} left` : `${n} in stock`, low]
}

export const difference = (system: number, counted: number) => counted === system ? 'matches' : counted < system ? `${system - counted} short` : `${counted - system} extra`

/** The till, the customer screen and sign-in have their own looks. */
export const wearsShop = (path: string | null) => !!path && /^\/pos(\/|$)/.test(path) && !/^\/pos\/(terminal|terminal-next|menu|display|login)(\/|$)/.test(path)

/** Australian notes and coins, as they lie in the drawer. */
export const MONEY = [
  { id: '100', name: '$100', cents: 10000, note: true, colour: '#4F7F52', size: 0 }, { id: '50', name: '$50', cents: 5000, note: true, colour: '#A9851A', size: 0 }, { id: '20', name: '$20', cents: 2000, note: true, colour: '#B5483B', size: 0 }, { id: '10', name: '$10', cents: 1000, note: true, colour: '#3F6E9C', size: 0 }, { id: '5', name: '$5', cents: 500, note: true, colour: '#A05A83', size: 0 },
  { id: '2', name: '$2', cents: 200, note: false, colour: '#C9A24A', size: 28 }, { id: '1', name: '$1', cents: 100, note: false, colour: '#C9A24A', size: 34 }, { id: '50c', name: '50c', cents: 50, note: false, colour: '#C3C9C4', size: 38 }, { id: '20c', name: '20c', cents: 20, note: false, colour: '#C3C9C4', size: 32 }, { id: '10c', name: '10c', cents: 10, note: false, colour: '#C3C9C4', size: 26 }, { id: '5c', name: '5c', cents: 5, note: false, colour: '#C3C9C4', size: 22 },
]
export const countCash = (n: Record<string, number>) => MONEY.reduce((t, m) => t + (n[m.id] ?? 0) * m.cents, 0) / 100

export interface DueOrder { status?: string | null; expected_date?: string | null; supplier_name?: string | null; pos_suppliers?: { name?: string | null } | null; supplier?: { name?: string | null } | null }
/** The next order with a date today or later that has not arrived. Null when nothing on file says so. */
export function nextDelivery(orders: DueOrder[], now: Date): { name: string; when: string } | null {
  const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, today = day(now), tomorrow = day(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))
  const next = orders.filter(o => o.expected_date && o.expected_date.slice(0, 10) >= today && !/draft|received|cancel|closed/i.test(o.status ?? '')).sort((a, b) => a.expected_date!.localeCompare(b.expected_date!))[0]
  const name = next && (next.pos_suppliers?.name ?? next.supplier?.name ?? next.supplier_name); if (!next || !name) return null
  const d = next.expected_date!.slice(0, 10)
  return { name, when: d === today ? 'Due today' : d === tomorrow ? 'Due tomorrow' : 'Due ' + new Date(d + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }) }
}
