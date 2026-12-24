import { bandFor, GROUPS, READ_ON, YEAR, type Band, type GroupKey, type Range } from './ato'

/** FEAT-186 (#38) — the sums, with nothing filled in: a figure that is not known stays unknown and says what is missing. Pure. */
export interface Figures {
  /** Completed sales without GST over the last `days`, and what that comes to in a year. Null = not enough trading. */
  sales: number; days: number; yearly: number | null
  /** Cost of the goods sold as a share of sales, from items whose cost is known; and the share of sales those items are. */
  goodsPct: number | null; goodsCoverage: number
  /** The item whose cost on file is highest against its price, when that cost is more than it sells for. */
  goodsSuspect?: string | null
  wages: number | null; wagesNote: string | null
  rentMonthly: number | null
}
export interface Line {
  key: 'goods' | 'labour' | 'rent'
  title: string; yours: number | null; range: Range | null; average: number | null
  verdict: 'in' | 'above' | 'below' | 'unknown'
  /** Dollars a month between yours and the nearest edge of the usual range. Null when inside it or not known. */
  gapMonthly: number | null
  says: string
  fix: { label: string; href: string } | null
}
export interface Comparison {
  group: GroupKey | null; groupLabel: string | null; plural: string | null; band: string | null; yearly: number | null
  lines: Line[]; reason: string | null; source: { url: string | null; year: string; read_on: string }
}

export const MIN_DAYS = 28
export const MIN_COVERAGE = 0.7
/** Goods costing this share of sales or more is a mistyped cost (a carton's price on one unit), not a trading result. */
export const MAX_GOODS_PCT = 95
const money = (n: number) => '$' + Math.round(n).toLocaleString('en-AU')
const one = (n: number) => Math.round(n * 10) / 10

function line(key: Line['key'], title: string, yours: number | null, range: Range | null, average: number | null, monthly: number, missing: { says: string; fix: Line['fix'] }, plural: string, highSays: string, lowSays: string): Line {
  if (!range) return { key, title, yours, range, average, verdict: 'unknown', gapMonthly: null, says: 'The tax office does not publish this one for ' + plural + '.', fix: null }
  if (yours === null) return { key, title, yours, range, average, verdict: 'unknown', gapMonthly: null, ...missing }
  const y = one(yours), usual = range[0] + '% to ' + range[1] + '%'
  if (y >= range[0] && y <= range[1]) return { key, title, yours: y, range, average, verdict: 'in', gapMonthly: null, says: 'Inside the usual ' + usual + '.', fix: null }
  const above = y > range[1], gap = Math.round((Math.abs(y - (above ? range[1] : range[0])) / 100) * monthly)
  return { key, title, yours: y, range, average, verdict: above ? 'above' : 'below', gapMonthly: gap, says: (above ? 'Above' : 'Below') + ' the usual ' + usual + ', by about ' + money(gap) + ' a month. ' + (above ? highSays : lowSays), fix: null }
}

export function bandWords(b: Band): string {
  return b.to === null ? 'more than ' + money(b.from) + ' a year' : money(b.from) + ' to ' + money(b.to) + ' a year'
}

export function compare(group: GroupKey | null, f: Figures): Comparison {
  const g = group ? GROUPS[group] : null
  const base = { group, groupLabel: g?.label ?? null, plural: g?.plural ?? null, band: null, yearly: f.yearly, lines: [] as Line[], source: { url: g?.page ?? null, year: YEAR, read_on: READ_ON } }
  if (!g || !group) return { ...base, reason: 'Choose the kind of shop closest to yours to compare with.' }
  if (f.yearly === null || f.sales <= 0) return { ...base, reason: 'This needs at least ' + MIN_DAYS + ' days of sales on the till. There ' + (f.days === 1 ? 'is 1 day' : 'are ' + f.days + ' days') + ' so far.' }
  const band = bandFor(group, f.yearly)
  if (!band) return { ...base, reason: 'Your sales come to about ' + money(f.yearly) + ' a year. The tax office publishes these from ' + money(g.bands[0].from) + ' a year.' }
  const monthly = f.yearly / 12
  const wrongCost = f.goodsPct !== null && f.goodsPct >= MAX_GOODS_PCT
  return { ...base, band: bandWords(band), reason: null, lines: [
    line('goods', 'Cost of what you sell', wrongCost ? null : f.goodsPct, band.goods, band.goodsAverage, monthly,
      { says: wrongCost ? 'The costs on file come to almost all of your sales or more, so at least one is wrong.' + (f.goodsSuspect ? ' Start with ' + f.goodsSuspect + ': its cost is more than it sells for.' : '') : f.goodsCoverage > 0 ? 'Only ' + Math.round(f.goodsCoverage * 100) + '% of your sales are items with a known cost, so this would mislead you.' : 'None of the items you sold has a known cost yet.', fix: { label: wrongCost ? 'Check costs' : 'Add costs', href: '/pos/products' } },
      g.plural, 'Look at waste, portion sizes, supplier prices and your own prices.', 'Good if it is real. Check your costs are up to date before you count on it.'),
    line('labour', 'Wages', f.wages === null ? null : (f.wages / f.sales) * 100, band.labour, null, monthly,
      { says: f.wagesNote ?? 'There are no timesheets for this time.', fix: { label: 'Open timesheets', href: '/dashboard/staff/timesheets' } },
      g.plural, 'Look at quiet hours with more people on than sales need.', 'If you work unpaid hours yourself, that is what makes this low.'),
    line('rent', 'Rent', f.rentMonthly === null ? null : (f.rentMonthly / monthly) * 100, band.rent, null, monthly,
      { says: 'Aria does not know your rent. Add it once under Expenses on the Cash flow page.', fix: { label: 'Add your rent', href: '/dashboard/cash-flow' } },
      g.plural, 'Rent moves only when a lease does. More sales in the same space brings it down.', 'Your rent is light for your sales.'),
  ] }
}
