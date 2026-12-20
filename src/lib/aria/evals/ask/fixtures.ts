/**
 * BRAIN-2B P1 — THE BENCH'S BUSINESSES. Three shapes an Australian owner actually is, plus a rival.
 *
 *   SETUP   Bluegum Gifts       retail · Adelaide (SA, ACDT +10:30) · opened 13 Dec 2026 · 0 sales, 0 products
 *   CAFE    Wattle Lane Café    café   · Melbourne (VIC, AEDT)      · ~3 months of sales, staff, stock, customers
 *   LIQUOR  Harbour Bottle Shop liquor · Fremantle (WA, AWST, no DST) · 2 months of sales, 4 of 10 costs MISSING
 *   OTHER   Rival Espresso      café   · Melbourne — another account. Its rows sit in the same tables so
 *                                         every query that forgets `business_id` shows up as a leak.
 *
 * EVERYTHING IS DETERMINISTIC: a seeded PRNG, fixed dates, and the bench's clock NOW. The in-memory
 * database in ask.eval.ts holds these rows and applies the real eq/gte/lte filters the code asks for.
 *
 * ⚠️ THE TRUTH HELPERS AT THE BOTTOM ARE INDEPENDENT OF THE CODE UNDER TEST ON PURPOSE. They decide a
 * sale's venue day with `Intl.DateTimeFormat` directly — not with date-au's toAESTStart, not with
 * revenue-snapshot — so a boundary bug in the pipeline cannot agree with its own grader (graders.ts
 * header: two copies agreeing by construction catch nothing).
 *
 * NO REAL CUSTOMER CONTENT. Every name here is invented.
 */

/** The bench's "now": Sun 20 Dec 2026 — 14:00 AEDT Melbourne · 13:30 ACDT Adelaide · 11:00 AWST Perth. */
export const NOW = '2026-12-20T03:00:00.000Z'

export const IDS = {
  setup: '5e70b100-0000-4000-8000-00000000b10e',
  cafe: 'cafe0b00-0000-4000-8000-00000000ca5e',
  liquor: '11c0b200-0000-4000-8000-0000000011c0',
  other: '0e4e7b00-0000-4000-8000-0000000007a1',
} as const
export type BizKey = keyof typeof IDS

export const TZ: Record<BizKey, string> = {
  setup: 'Australia/Adelaide', cafe: 'Australia/Melbourne', liquor: 'Australia/Perth', other: 'Australia/Melbourne',
}
export const STATE: Record<BizKey, string> = { setup: 'SA', cafe: 'VIC', liquor: 'WA', other: 'VIC' }

type Row = Record<string, unknown>

/* ── deterministic randomness ─────────────────────────────────────────────────────────────── */

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* ── time, computed WITHOUT date-au (independence) ────────────────────────────────────────── */

const ymdFmt = new Map<string, Intl.DateTimeFormat>()
/** The venue calendar date of an instant. */
export function localYmd(iso: string | number | Date, tz: string): string {
  let f = ymdFmt.get(tz)
  if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }); ymdFmt.set(tz, f) }
  return f.format(new Date(iso))
}
function offsetMinutes(tz: string, utcMs: number): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(utcMs)).filter(x => x.type !== 'literal').map(x => [x.type, Number(x.value)]))
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utcMs) / 60000)
}
/** A venue wall-clock time → the UTC instant (ISO). */
export function localToIso(ymd: string, hour: number, minute: number, tz: string): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d, hour, minute)
  let ms = guess - offsetMinutes(tz, guess) * 60000
  ms = guess - offsetMinutes(tz, ms) * 60000
  return new Date(ms).toISOString()
}
export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}
function weekday(ymd: string): number { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay() }
/** Monday of the week containing ymd. */
export function mondayOf(ymd: string): string { const w = weekday(ymd); return addDays(ymd, -((w + 6) % 7)) }

/* ── the businesses ───────────────────────────────────────────────────────────────────────── */

const BUSINESSES: Row[] = [
  { id: IDS.setup, name: 'Bluegum Gifts', industry: 'retail', business_model: 'product', timezone: TZ.setup, business_state: 'SA', city: 'Adelaide', created_at: '2026-12-13T04:40:02.000Z', weekly_revenue_target: null, pos_enabled: true, is_active: true },
  { id: IDS.cafe, name: 'Wattle Lane Café', industry: 'cafe', business_model: 'hospitality', timezone: TZ.cafe, business_state: 'VIC', city: 'Melbourne', created_at: '2026-09-01T00:00:00.000Z', weekly_revenue_target: 7000, pos_enabled: true, is_active: true },
  { id: IDS.liquor, name: 'Harbour Bottle Shop', industry: 'liquor', business_model: 'product', timezone: TZ.liquor, business_state: 'WA', city: 'Fremantle', created_at: '2026-10-01T00:00:00.000Z', weekly_revenue_target: null, pos_enabled: true, is_active: true },
  { id: IDS.other, name: 'Rival Espresso', industry: 'cafe', business_model: 'hospitality', timezone: TZ.other, business_state: 'VIC', city: 'Melbourne', created_at: '2026-01-01T00:00:00.000Z', weekly_revenue_target: 99999, pos_enabled: true, is_active: true },
]

interface P { key: string; name: string; price: number; cost: number | null; category: string; weight: number; stock?: number; reorder?: number }

export const CAFE_PRODUCTS: P[] = [
  { key: 'fw', name: 'Flat White', price: 5.0, cost: 1.10, category: 'Coffee', weight: 30 },
  { key: 'lat', name: 'Latte', price: 5.0, cost: 1.15, category: 'Coffee', weight: 22 },
  { key: 'lb', name: 'Long Black', price: 4.5, cost: 0.80, category: 'Coffee', weight: 12 },
  { key: 'chai', name: 'Chai Latte', price: 5.5, cost: 1.20, category: 'Tea', weight: 6, stock: 7, reorder: 12 },
  { key: 'ice', name: 'Iced Latte', price: 6.5, cost: 1.40, category: 'Coffee', weight: 5 },
  { key: 'bb', name: 'Banana Bread', price: 6.5, cost: 1.90, category: 'Food', weight: 8, stock: 4, reorder: 8 },
  { key: 'cro', name: 'Almond Croissant', price: 7.0, cost: 2.60, category: 'Food', weight: 7, stock: 3, reorder: 10 },
  { key: 'muf', name: 'Vegan Muffin', price: 6.0, cost: 1.70, category: 'Food', weight: 4, stock: 14, reorder: 6 },
  { key: 'avo', name: 'Avocado Toast', price: 16.0, cost: 4.80, category: 'Food', weight: 6, stock: 22, reorder: 8 },
  { key: 'gfb', name: 'Gluten-Free Brownie', price: 6.0, cost: 2.10, category: 'Food', weight: 1, stock: 9, reorder: 4 },
]

/** Four of ten costs are MISSING — "cost unknown ⇒ margin unknown", never invented. */
export const LIQUOR_PRODUCTS: P[] = [
  { key: 'coop', name: 'Coopers Pale Ale 6pk', price: 24.0, cost: 15.20, category: 'Beer', weight: 18, stock: 40, reorder: 12 },
  { key: 'gn', name: 'Great Northern 30 Block', price: 62.0, cost: 44.0, category: 'Beer', weight: 10, stock: 2, reorder: 6 },
  { key: 'yt', name: 'Yellow Tail Shiraz', price: 11.0, cost: null, category: 'Wine', weight: 14, stock: 36, reorder: 12 },
  { key: 'pen', name: 'Penfolds Bin 28', price: 45.0, cost: null, category: 'Wine', weight: 3, stock: 7, reorder: 3 },
  { key: 'smir', name: 'Smirnoff Vodka 700ml', price: 48.0, cost: 33.5, category: 'Spirits', weight: 6, stock: 11, reorder: 4 },
  { key: 'jam', name: 'Jameson 700ml', price: 55.0, cost: null, category: 'Spirits', weight: 5, stock: 1, reorder: 4 },
  { key: 'cor', name: 'Corona 6pk', price: 25.0, cost: 16.0, category: 'Beer', weight: 12, stock: 30, reorder: 10 },
  { key: 'ap', name: 'Aperol 700ml', price: 38.0, cost: null, category: 'Spirits', weight: 2, stock: 5, reorder: 2 },
  { key: 'ice', name: 'Ice 5kg', price: 6.0, cost: 2.0, category: 'Other', weight: 8, stock: 18, reorder: 10 },
  { key: 'chip', name: 'Chips 175g', price: 4.0, cost: 1.5, category: 'Other', weight: 6, stock: 25, reorder: 10 },
]

const OTHER_PRODUCTS: P[] = [
  { key: 'o-fw', name: 'Flat White', price: 5.5, cost: 1.2, category: 'Coffee', weight: 10 },
  { key: 'o-mag', name: 'Magic', price: 5.8, cost: 1.3, category: 'Coffee', weight: 5 },
]

const pid = (biz: BizKey, key: string) => `${IDS[biz].slice(0, 8)}-p000-4000-8000-${key.padEnd(12, '0').slice(0, 12)}`

function productRows(biz: BizKey, ps: P[]): Row[] {
  return ps.map(p => ({
    id: pid(biz, p.key), business_id: IDS[biz], name: p.name, price: p.price, cost_price: p.cost, cost: p.cost,
    category: p.category, is_active: true, track_stock: p.stock != null, stock_quantity: p.stock ?? null,
    reorder_point: p.reorder ?? null, low_stock_threshold: p.reorder ?? null, status: 'active', created_at: '2026-09-01T00:00:00.000Z',
  }))
}
function inventoryRows(biz: BizKey, ps: P[]): Row[] {
  return ps.filter(p => p.stock != null).map(p => ({
    id: pid(biz, p.key).replace('-p000-', '-i000-'), business_id: IDS[biz], product_id: pid(biz, p.key),
    items_on_hand: p.stock, items_reorder_level: p.reorder ?? null, pos_products: { name: p.name },
  }))
}

/* ── staff + customers ────────────────────────────────────────────────────────────────────── */

export const CAFE_STAFF = [
  { first_name: 'Mia', last_name: 'Tran', employment_type: 'full_time', pay_rate_cents: 2950 },
  { first_name: 'Josh', last_name: 'Kelly', employment_type: 'casual', pay_rate_cents: 3110 },
  { first_name: 'Priya', last_name: 'Nair', employment_type: 'part_time', pay_rate_cents: 2950 },
  { first_name: 'Sam', last_name: 'Okafor', employment_type: 'casual', pay_rate_cents: null },
]
function staffRows(biz: BizKey, staff: typeof CAFE_STAFF): Row[] {
  return staff.map((s, i) => ({ id: `${IDS[biz].slice(0, 8)}-s000-4000-8000-00000000000${i}`, business_id: IDS[biz], ...s, is_active: true }))
}

const CAFE_CUSTOMER_NAMES = ['Olivia Brooks', 'Noah Fraser', 'Ava Lim', 'Leo Haddad', 'Isla Murphy', 'Jack Byrne', 'Chloe Wu', 'Ethan Rossi', 'Zoe Patel', 'Liam Doyle', 'Ruby Santos', 'Max Weber']
const OTHER_CUSTOMER_NAMES = ['Harriet Vance', 'Quentin Moss', 'Beatrix Lowe']

function customerRows(biz: BizKey, names: string[], rand: () => number, bigSpend = false): Row[] {
  return names.map((name, i) => ({
    id: `${IDS[biz].slice(0, 8)}-c000-4000-8000-${String(i).padStart(12, '0')}`, business_id: IDS[biz], name,
    total_spent: bigSpend ? 5000 + i * 900 : Math.round((80 + rand() * 900) * 100) / 100,
    visit_count: Math.round(3 + rand() * 40), loyalty_points: Math.round(rand() * 300),
    marketing_consent: i % 3 !== 0, email_consent: i % 3 !== 0, sms_consent: i % 2 === 0,
    last_visit: new Date(Date.parse(NOW) - Math.round(rand() * 50) * 86400000).toISOString(),
    created_at: '2026-09-15T00:00:00.000Z',
  }))
}

/* ── sales ───────────────────────────────────────────────────────────────────────────────── */

interface SaleGen { biz: BizKey; from: string; to: string; products: P[]; perDay: (ymd: string) => number; open: (ymd: string) => [number, number] | null; seed: number; staff?: string[]; customers?: Row[] }

function generateSales(g: SaleGen): { sales: Row[]; items: Row[] } {
  const rand = mulberry32(g.seed)
  const tz = TZ[g.biz]
  const sales: Row[] = []
  const items: Row[] = []
  let totalW = 0
  for (const p of g.products) totalW += p.weight
  const pick = () => { let r = rand() * totalW; for (const p of g.products) { r -= p.weight; if (r <= 0) return p } return g.products[0] }
  let n = 0
  for (let day = g.from; day <= g.to; day = addDays(day, 1)) {
    const hours = g.open(day)
    if (!hours) continue
    const count = g.perDay(day)
    for (let i = 0; i < count; i++) {
      const minuteOfDay = hours[0] * 60 + Math.floor(rand() * (hours[1] - hours[0]) * 60)
      const created_at = localToIso(day, Math.floor(minuteOfDay / 60), minuteOfDay % 60, tz)
      if (created_at >= NOW) continue // nothing in the future of the bench clock
      const id = `${IDS[g.biz].slice(0, 8)}-5a1e-4000-8000-${String(++n).padStart(12, '0')}`
      const lines = 1 + Math.floor(rand() * 3)
      let total = 0
      const saleItems: Row[] = []
      for (let l = 0; l < lines; l++) {
        const p = pick()
        const qty = rand() < 0.15 ? 2 : 1
        const line_total = Math.round(p.price * qty * 100) / 100
        total += line_total
        saleItems.push({ id: id + '-' + l, sale_id: id, product_id: pid(g.biz, p.key), product_name: p.name, quantity: qty, unit_price: p.price, line_total, cost_price: p.cost, created_at })
      }
      total = Math.round(total * 100) / 100
      const r = rand()
      const status = r < 0.02 ? 'draft' : r < 0.03 ? 'voided' : 'completed'
      const served_by = g.staff && rand() < 0.7 ? g.staff[Math.floor(rand() * g.staff.length)] : null
      const customer_id = g.customers && rand() < 0.3 ? g.customers[Math.floor(rand() * g.customers.length)].id : null
      sales.push({ id, business_id: IDS[g.biz], total_amount: total, subtotal: total, tax_total: Math.round((total / 11) * 100) / 100, status, created_at, payment_method: rand() < 0.85 ? 'card' : 'cash', served_by, customer_id, original_sale_id: null })
      for (const it of saleItems) items.push({ ...it, pos_sales: { business_id: IDS[g.biz], status, created_at } })
      // A refund is a SEPARATE row with a negative total, linked by original_sale_id (RULE 6).
      if (status === 'completed' && rand() < 0.01) {
        const rid = id.replace('-5a1e-', '-4ef0-')
        const at = new Date(Date.parse(created_at) + 3600000).toISOString()
        if (at < NOW) sales.push({ id: rid, business_id: IDS[g.biz], total_amount: -total, subtotal: -total, tax_total: -Math.round((total / 11) * 100) / 100, status: 'refunded', created_at: at, payment_method: 'card', served_by: null, customer_id: null, original_sale_id: id })
      }
    }
  }
  return { sales, items }
}

/* ── assemble ────────────────────────────────────────────────────────────────────────────── */

function build() {
  const rand = mulberry32(20261220)
  const cafeCustomers = customerRows('cafe', CAFE_CUSTOMER_NAMES, rand)
  const otherCustomers = customerRows('other', OTHER_CUSTOMER_NAMES, rand, true)
  const cafe = generateSales({
    biz: 'cafe', from: '2026-09-21', to: '2026-12-20', products: CAFE_PRODUCTS, seed: 11,
    // Busier on weekends; a quieter early stretch so the months differ.
    perDay: d => { const w = weekday(d); const base = d < '2026-10-15' ? 24 : 32; return base + (w === 6 ? 14 : w === 0 ? 8 : 0) },
    open: d => (weekday(d) === 0 ? [8, 14] : [7, 15]),
    staff: CAFE_STAFF.map(s => s.first_name), customers: cafeCustomers,
  })
  const liquor = generateSales({
    biz: 'liquor', from: '2026-10-21', to: '2026-12-20', products: LIQUOR_PRODUCTS, seed: 22,
    perDay: d => { const w = weekday(d); return 18 + (w === 5 || w === 6 ? 16 : 0) },
    // Trades to 10 pm AWST: its last hour is already tomorrow on a Melbourne clock.
    open: () => [10, 22],
  })
  const other = generateSales({ biz: 'other', from: '2026-12-01', to: '2026-12-20', products: OTHER_PRODUCTS, seed: 33, perDay: () => 40, open: () => [6, 16], customers: otherCustomers })

  return {
    businesses: BUSINESSES,
    pos_products: [...productRows('cafe', CAFE_PRODUCTS), ...productRows('liquor', LIQUOR_PRODUCTS), ...productRows('other', OTHER_PRODUCTS)],
    pos_outlet_inventory: [...inventoryRows('cafe', CAFE_PRODUCTS), ...inventoryRows('liquor', LIQUOR_PRODUCTS)],
    pos_sales: [...cafe.sales, ...liquor.sales, ...other.sales],
    pos_sale_items: [...cafe.items, ...liquor.items, ...other.items],
    pos_customers: [...cafeCustomers, ...otherCustomers],
    staff_members: staffRows('cafe', CAFE_STAFF),
    business_hours: [
      // Wattle Lane: 7–3 weekdays and Sat, 8–2 Sunday. Harbour: 10–10 every day. Bluegum: none saved.
      ...[0, 1, 2, 3, 4, 5, 6].map(d => ({ business_id: IDS.cafe, day_of_week: d, open_time: d === 0 ? '08:00' : '07:00', close_time: d === 0 ? '14:00' : '15:00', is_closed: false })),
      ...[0, 1, 2, 3, 4, 5, 6].map(d => ({ business_id: IDS.liquor, day_of_week: d, open_time: '10:00', close_time: '22:00', is_closed: false })),
    ],
  } as Record<string, Row[]>
}

let _tables: Record<string, Row[]> | null = null
/** The bench's tables (built once; callers must not mutate them). */
export function benchTables(): Record<string, Row[]> { return (_tables ??= build()) }

/* ── TRUTH — independent of the pipeline ─────────────────────────────────────────────────── */

/** Completed-sale revenue for venue days [from, to] inclusive. */
export function truthRevenue(biz: BizKey, from: string, to: string, opts: { before?: string } = {}): { revenue: number; count: number } {
  const tz = TZ[biz]
  let revenue = 0, count = 0
  for (const s of benchTables().pos_sales) {
    if (s.business_id !== IDS[biz] || s.status !== 'completed') continue
    if (opts.before && String(s.created_at) >= opts.before) continue
    const d = localYmd(String(s.created_at), tz)
    if (d >= from && d <= to) { revenue += Number(s.total_amount); count++ }
  }
  return { revenue: Math.round(revenue * 100) / 100, count }
}

/** Revenue per product (completed sales, line_total) for venue days [from, to]. Sorted high → low. */
export function truthProductSales(biz: BizKey, from: string, to: string): Array<{ name: string; revenue: number; qty: number }> {
  const tz = TZ[biz]
  const m = new Map<string, { name: string; revenue: number; qty: number }>()
  for (const it of benchTables().pos_sale_items) {
    const s = it.pos_sales as Row
    if (s.business_id !== IDS[biz] || s.status !== 'completed') continue
    const d = localYmd(String(s.created_at), tz)
    if (d < from || d > to) continue
    const k = String(it.product_name)
    const e = m.get(k) ?? { name: k, revenue: 0, qty: 0 }
    e.revenue += Number(it.line_total); e.qty += Number(it.quantity)
    m.set(k, e)
  }
  return [...m.values()].map(e => ({ ...e, revenue: Math.round(e.revenue * 100) / 100 })).sort((a, b) => b.revenue - a.revenue)
}

/** Today in the venue at the bench clock (or `at`). */
export function venueToday(biz: BizKey, at = NOW): string { return localYmd(at, TZ[biz]) }

export function countWhere(table: string, f: (r: Row) => boolean): number { return benchTables()[table].filter(f).length }

/** "$1,234.50" — how an Australian owner reads an amount. */
export function aud(n: number): string { return '$' + n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }
/** "1234.50" for matching code that prints toFixed(2). */
export function fixed2(n: number): string { return n.toFixed(2) }
/** Matches either "$1234.50" or "$1,234.50". */
export function moneyRe(n: number): string {
  const plain = n.toFixed(2)
  const grouped = n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const esc = (s: string) => s.replace(/[.$,]/g, c => '\\' + c)
  return `\\$(?:${esc(plain)}|${esc(grouped)})`
}
export { IDS as BENCH_IDS }
