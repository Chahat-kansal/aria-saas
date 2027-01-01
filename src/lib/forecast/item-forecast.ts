/**
 * M140 — HOW MANY OF ONE ITEM TO EXPECT, and how wrong that has been. Plain sums, no model, pure and client-safe.
 *
 *   usual   the average of the last four of the same weekday (public holidays and days the shop did not trade are skipped)
 *   trend   a trading day in the last two weeks beside one in the last four, never more than a fifth down or a quarter up
 *   holiday the shop's own past public holidays beside its usual days; with none on record the usual is kept and the screen says so
 *   weather only when the day's top temperature is stored and three of the last eight same weekdays have one within 4 degrees
 *
 * The accuracy is measured, not claimed: each of the last 28 trading days is forecast again from only what came before it and put beside what
 * really sold. It is shown with the plainest guess there is (the same as last week), so a forecast that is no better says so.
 */
import { addDaysYmd } from '@/lib/date-au'

export interface ForecastInput {
  /** Units of this item by venue date. A day not in here sold none. */
  units: Map<string, number>
  /** Dates the shop sold anything at all, with the day's takings. */
  shop: Map<string, number>
  /** The venue's date now. Today itself is never used as history: it is not over. */
  today: string
  holiday: (date: string) => boolean
  /** Stored top temperatures by date. */
  temps?: Map<string, number>
}
export interface DayForecast { date: string; qty: number; holiday: 'adjusted' | 'no_past' | null; weather: boolean }
export interface ItemAccuracy { days: number; /** Out by this many a day on average. */ off_by: number; /** Sold this many a day on those days. */ sold: number; /** The same, for "the same as last week". */ last_week_off_by: number | null }
export type ItemForecast =
  | { ok: true; from: string; days: number; qty: number; per_day: DayForecast[]; /** What sold over the same weekdays in each of the last four weeks, newest first. null = the shop did not trade. */ last_four: Array<{ date: string; qty: number | null }>; trend_pct: number; accuracy: ItemAccuracy | null }
  | { ok: false; why: string; last_four: Array<{ date: string; qty: number | null }> }

export const NOT_ENOUGH = 'Not enough sales yet'
const SAME = 4, LOOK_BACK = 8, ENOUGH_UNITS = 5
const mean = (x: number[]) => x.reduce((t, v) => t + v, 0) / x.length

function firstSold(i: ForecastInput): string | null { let f: string | null = null; for (const [d, q] of i.units) if (q > 0 && (!f || d < f)) f = d; return f }

/** One day, from nothing later than `asOf` (not included). null = not enough to go on. */
export function forecastDay(i: ForecastInput, date: string, asOf: string, first = firstSold(i)): DayForecast | null {
  if (!first) return null
  const same: string[] = []
  for (let n = 1; n <= 14 && same.length < LOOK_BACK; n++) { const d = addDaysYmd(date, -7 * n); if (d < first) break; if (d < asOf && i.shop.has(d) && !i.holiday(d)) same.push(d) }
  if (same.length < SAME) return null
  let days = same.slice(0, SAME), weather = false
  const t = i.temps?.get(date)
  if (t !== undefined) { const near = same.filter(d => { const x = i.temps!.get(d); return x !== undefined && Math.abs(x - t) <= 4 }); if (near.length >= 3) { days = near.slice(0, SAME); weather = true } }
  let qty = mean(days.map(d => i.units.get(d) ?? 0)) * trendOf(i, asOf), holiday: DayForecast['holiday'] = null
  if (i.holiday(date)) { const f = holidayFactor(i, asOf); holiday = f === null ? 'no_past' : 'adjusted'; if (f !== null) qty *= f }
  return { date, qty: Math.max(0, qty), holiday, weather }
}

/** Recent trading days beside the month they sit in. 1 when there is too little to tell. */
export function trendOf(i: ForecastInput, asOf: string): number {
  // Whole weeks on both sides, so a busy Saturday is in each of them as often as it should be.
  const since = (n: number) => [...i.shop.keys()].filter(d => d < asOf && d >= addDaysYmd(asOf, -n) && !i.holiday(d)), month = since(28), late = since(14)
  if (month.length < 16 || late.length < 8) return 1
  const a = (x: string[]) => x.reduce((t, d) => t + (i.units.get(d) ?? 0), 0), all = a(month)
  return all < 20 ? 1 : Math.min(1.25, Math.max(0.8, (a(late) / late.length) / (all / month.length)))
}
/** What public holidays have done to this shop's takings: each beside the usual of its own weekday. */
function holidayFactor(i: ForecastInput, asOf: string): number | null {
  const r: number[] = []
  for (const [d, took] of i.shop) {
    if (d >= asOf || !i.holiday(d)) continue
    const usual = [1, 2, 3, 4].map(n => addDaysYmd(d, -7 * n)).filter(x => i.shop.has(x) && !i.holiday(x)).map(x => i.shop.get(x)!)
    if (usual.length >= 2 && mean(usual) > 0) r.push(took / mean(usual))
  }
  return r.length ? Math.min(3, mean(r)) : null
}

export function accuracyOf(i: ForecastInput, first = firstSold(i)): ItemAccuracy | null {
  const days = [...i.shop.keys()].filter(d => d < i.today).sort().slice(-28), off: number[] = [], naive: number[] = [], sold: number[] = []
  for (const d of days) {
    const f = forecastDay(i, d, d, first)
    if (!f) continue
    const real = i.units.get(d) ?? 0, before = addDaysYmd(d, -7)
    off.push(Math.abs(f.qty - real)); sold.push(real)
    if (i.shop.has(before)) naive.push(Math.abs((i.units.get(before) ?? 0) - real))
  }
  // Two weeks is the least that holds every weekday twice.
  if (off.length < 14) return null
  const r = (x: number) => Math.round(x * 10) / 10
  return { days: off.length, off_by: r(mean(off)), sold: r(mean(sold)), last_week_off_by: naive.length === off.length ? r(mean(naive)) : null }
}

/** `from` today or later, over `days` days. */
export function forecastItem(i: ForecastInput, from: string, days: number): ItemForecast {
  const first = firstSold(i), dates = Array.from({ length: days }, (_, n) => addDaysYmd(from, n))
  const ahead = Math.max(0, Math.ceil(dates.filter(d => d >= i.today).length ? (Date.parse(dates[days - 1]) - Date.parse(i.today) + 86_400_000) / (7 * 86_400_000) : 0))
  // The newest whole set of the same weekdays that is already over.
  const last_four = [0, 1, 2, 3].map(n => { const set = dates.map(d => addDaysYmd(d, -7 * (Math.max(1, ahead) + n))), open = set.filter(d => i.shop.has(d)); return { date: set[0], qty: open.length ? open.reduce((t, d) => t + (i.units.get(d) ?? 0), 0) : null } })
  const recent = [...i.units].filter(([d, q]) => d < i.today && d >= addDaysYmd(i.today, -56) && q > 0).reduce((t, [, q]) => t + q, 0)
  if (!first || recent < ENOUGH_UNITS) return { ok: false, why: NOT_ENOUGH, last_four }
  const shut = (d: string) => !i.holiday(d) && [1, 2, 3, 4].every(n => !i.shop.has(addDaysYmd(d, -7 * (Math.max(1, ahead) + n - 1)))) // a weekday the shop never opens
  const per_day: DayForecast[] = []
  for (const d of dates) {
    const f = forecastDay(i, d, i.today, first)
    if (f) per_day.push(f)
    else if (shut(d) && days > 1) per_day.push({ date: d, qty: 0, holiday: null, weather: false })
    else return { ok: false, why: NOT_ENOUGH, last_four }
  }
  return { ok: true, from, days, qty: Math.round(per_day.reduce((t, d) => t + d.qty, 0) * 10) / 10, per_day, last_four, trend_pct: Math.round((trendOf(i, i.today) - 1) * 100), accuracy: accuracyOf(i, first) }
}

const n1 = (x: number) => (x >= 10 || Number.isInteger(x) ? String(Math.round(x)) : x.toFixed(1))
const WD = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']
/** The lines under an item: what to expect, what the last four were, and how far out it has been. */
export function forecastWords(f: ItemForecast, days: number, from: string): { expect: string; before: string; accuracy: string | null; notes: string[] } {
  const sold = f.last_four.some(x => x.qty !== null), before = sold ? `Last four ${days === 1 ? WD[new Date(from + 'T12:00:00Z').getUTCDay()] : days === 7 ? 'weeks' : `times over the same ${days} days`}: ${f.last_four.map(x => (x.qty === null ? 'closed' : n1(x.qty))).join(', ')}` : ''
  if (!f.ok) return { expect: `${f.why} for a forecast`, before, accuracy: null, notes: [] }
  const a = f.accuracy, notes: string[] = []
  if (Math.abs(f.trend_pct) >= 3) notes.push(`Selling ${Math.abs(f.trend_pct)}% ${f.trend_pct > 0 ? 'more' : 'less'} lately, and that is in it.`)
  if (f.per_day.some(d => d.holiday === 'adjusted')) notes.push('There is a public holiday in it, set by how yours have gone before.')
  if (f.per_day.some(d => d.holiday === 'no_past')) notes.push('There is a public holiday in it and no past one to go by, so it may be out.')
  if (f.per_day.some(d => d.weather)) notes.push('Worked out from days about as warm.')
  return {
    expect: `Expect about ${n1(f.qty)} ${days === 1 ? '' : `over ${days} days`}`.trim(), before, notes,
    accuracy: a ? `Tested on your last ${a.days} trading days: out by ${n1(a.off_by)} a day, selling ${n1(a.sold)} a day.` + (a.last_week_off_by === null ? '' : a.last_week_off_by > a.off_by ? ` Guessing the same as last week was out by ${n1(a.last_week_off_by)}.` : ' No better than guessing the same as last week.') : 'Too few days yet to say how accurate this is.',
  }
}
