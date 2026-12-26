/**
 * TEAM-8 — the extra payment on annual leave ("leave loading"), from the award that covers the shop. Pure.
 *
 * READ 26 DEC 2026 on awards.fairwork.gov.au (the date is what each page says it is current to):
 *  retail      MA000004 cl. 28.3 (10 Dec 2025, PR794061): during paid annual leave, the greater of 17.5% of the employee's MINIMUM hourly rate for all
 *              ordinary hours in the period, and that rate for those hours with the clause 22 penalty rates in it. Shiftworkers: clause 25 rates instead.
 *  fast_food   MA000003 cl. 22.2 (10 Dec 2025, PR794060): on the MINIMUM rate in clause 15, the greater of 17.5% for all ordinary hours, and the WEEKEND
 *              penalty amounts (clause 21 rate less the minimum) for the hours they would have worked on a weekend. Evenings are not in it.
 *  hospitality MA000009 cl. 30.3 (27 Aug 2024, PR777967) and restaurant MA000119 cl. 25.3 (27 Aug 2024, PR778103): 17.5% of what the National
 *              Employment Standards pay for the leave, which is their own base rate for the ordinary hours. Nothing is compared.
 * In all four annual leave "does not apply to casual employees" (28.1, 22.1, 30.1, 25.1), and nothing gives a loading on any other leave.
 *
 * HOW IT IS READ. Retail's second figure is a whole rate and its first is only an extra, so the extra in the second (the penalty rate less the
 * minimum) is what is compared, as fast food says outright. Both are totals for the WHOLE leave, not hour by hour; a leave over two pays keeps the
 * same choice, and each day has its own cents, so the parts add up to the whole.
 *
 * Super is paid on it: ato.gov.au "Super on annual leave loading" (read the same day) counts it unless there is written evidence that it is for
 * lost overtime, and none of these clauses says so. Tax: it is added to the leave pay before withholding (ato.gov.au, leave payments).
 */
import { dollars } from './dollars'
import { VERIFIED_AWARDS, type VerifiedAwardKind } from './award-pay'
import type { LeaveDay } from './leave-count'

const PCT = 0.175
const CLAUSE: Record<VerifiedAwardKind, { name: string; clause: string; on: 'minimum' | 'leave_pay'; compare: 'penalty' | 'weekend' | null }> = {
  retail: { name: 'General Retail Industry Award', clause: 'cl. 28.3(c)', on: 'minimum', compare: 'penalty' },
  fast_food: { name: 'Fast Food Industry Award', clause: 'cl. 22.2', on: 'minimum', compare: 'weekend' },
  hospitality: { name: 'Hospitality Award', clause: 'cl. 30.3', on: 'leave_pay', compare: null },
  restaurant: { name: 'Restaurant Award', clause: 'cl. 25.3', on: 'leave_pay', compare: null },
}
export const LOADING_LABEL = 'Annual leave loading'
export interface LoadingItem { leave_id: string; dates: string[]; hours: number; cents: number; basis: 'percent' | 'penalty'; /** The hourly rate it is worked out on. */ rate_cents: number; award: VerifiedAwardKind; reason: string }
export interface LoadingInput {
  awards: VerifiedAwardKind[]
  /** Their own base rate, the one the leave itself is paid at. */
  base_cents: number
  /** The award's minimum for their level (and age), dollars an hour. Missing = the level is not on record. */
  minimum: Partial<Record<VerifiedAwardKind, number>>
  /** Fast food only: Sunday is 125% for level 1 and 150% for levels 2 and 3. null = not on record. */
  fast_food_level?: string | null
  /** Every day of the WHOLE leave with its hours. null = the stored days do not match the count, so only the hours paid now are known. */
  days: LeaveDay[] | null
  /** The dates this pay run pays, and their hours of leave. */
  dates: string[]; hours: number; leave_id: string
}
export type Loading = { item: LoadingItem; notes: string[] } | { why_not: string }

const HOUR = 3600_000, money = dollars
/** How far above the ordinary rate a stretch of work is on average: 0.25 = a quarter more. Penalty rates start and stop on the hour. */
function uplift(k: VerifiedAwardKind, work: Array<[number, number]>, level: string | null): number {
  const c = VERIFIED_AWARDS[k].ft_pt, only = CLAUSE[k].compare; let all = 0, extra = 0
  for (const [a, z] of work) for (let t = a; t < z;) {
    const end = Math.min(z, (Math.floor(t / HOUR) + 1) * HOUR), at = new Date(t), dow = at.getUTCDay(), h = at.getUTCHours()
    const sunday = k === 'fast_food' && level === '1' ? 1.25 : c.sunday, pct = dow === 6 ? c.saturday : dow === 0 ? sunday : only === 'penalty' ? c.weekday_bands.find(b => h >= b.from && h < b.to)?.pct ?? 1 : 1
    all += end - t; extra += (end - t) * Math.max(0, (pct ?? 1) - 1); t = end
  }
  return all > 0 ? extra / all : 0
}
/** Work that may be shiftwork under the retail award (cl. 24): it starts from 6 pm to before 5 am, and is not over by 9 pm the same evening. */
const night = (d: LeaveDay) => { const w = d.work ?? []; if (!w.length) return false; const a = w[0][0], z = w[w.length - 1][1], h = new Date(a).getUTCHours(), midnight = Math.floor(a / 86_400_000) * 86_400_000; return h < 5 || z > midnight + 24 * HOUR || (h >= 18 && z > midnight + 21 * HOUR) }

function under(k: VerifiedAwardKind, i: LoadingInput): { item: LoadingItem; notes: string[] } {
  const c = CLAUSE[k], notes: string[] = [], min = i.minimum[k], lowest = VERIFIED_AWARDS[k].min_hourly * 100
  const rate = c.on === 'leave_pay' ? i.base_cents : min != null ? Math.round(min * 100) : Math.max(i.base_cents, lowest), pay = new Set(i.dates)
  if (c.on === 'minimum' && min == null) notes.push('Their award level is not on their profile, so the loading is on their own rate, which is not less than the award asks. Set the level to use the award minimum.')
  const what = c.on === 'leave_pay' ? `the ${money(rate)} an hour the leave is paid at` : min != null ? `the ${money(rate)} an hour award minimum for their level` : `their ${money(rate)} an hour`, source = `${c.name}, ${c.clause}`
  const out = (cents: number, hours: number, basis: LoadingItem['basis'], reason: string) => ({ item: { leave_id: i.leave_id, dates: i.dates, hours: +hours.toFixed(2), cents, basis, rate_cents: rate, award: k, reason }, notes })
  if (!i.days) {
    if (c.compare) notes.push('The days of this leave could not be matched to shifts, so the loading is 17.5%, the least the award allows. If they would have worked weekends or evenings, check whether those rates come to more.')
    return out(Math.round(i.hours * rate * PCT), i.hours, 'percent', `17.5% of ${what}, for the hours of annual leave. ${source}.`)
  }
  const unknown = !!c.compare && i.days.some(d => !d.work)
  if (unknown) notes.push('There were no shift times to go on for this leave, so the loading is 17.5%, the least the award allows. If they would have worked weekends or evenings, check whether those rates come to more.')
  if (k === 'retail' && i.days.some(night)) notes.push('Some of these shifts are at night. If they are employed as a shiftworker, clause 25 rates may come to more than this loading: Aria has not worked that out.')
  const flat = i.days.map(d => d.hours * rate * PCT), pen = i.days.map(d => (c.compare && !unknown ? d.hours * rate * uplift(k, d.work!, i.fast_food_level ?? null) : 0))
  const sum = (x: number[]) => x.reduce((a, b) => a + b, 0), a = sum(flat), b = sum(pen), higher = b > a + 1e-6, each = higher ? pen : flat
  let run = 0, cents = 0, hours = 0
  i.days.forEach((d, n) => { const was = Math.round(run + 1e-7); run += each[n]; if (pay.has(d.day)) { cents += Math.round(run + 1e-7) - was; hours += d.hours } })
  const rates = c.compare === 'penalty' ? 'weekend and evening rates' : 'weekend rates', whole = `for the whole leave`
  const reason = !c.compare || unknown ? `17.5% of ${what}. ${source}.`
    : higher ? `The ${rates} they would have had, above ${what}: ${money(b)} ${whole}, more than 17.5% (${money(a)}). ${source}.`
    : `17.5% of ${what}: ${money(a)} ${whole}. The ${rates} they would have had come to ${money(b)}, which is not more. ${source}.`
  return out(cents, hours, higher ? 'penalty' : 'percent', reason)
}

/** The loading for the part of one annual leave that this pay run pays, or why it was not worked out. The caller has checked: annual leave, approved, not casual. */
export function leaveLoading(i: LoadingInput): Loading {
  // Every award at once is what an unset or unknown kind of business gives: nobody has said which one it is.
  if (!i.awards.length || i.awards.length >= Object.keys(CLAUSE).length) return { why_not: 'Aria does not know which award covers this shop. Set the kind of business in Settings, or add the loading yourself.' }
  const all = i.awards.map(k => under(k, i)), first = all[0]
  if (all.some(x => x.item.cents !== first.item.cents)) return { why_not: `more than one award may cover this shop and they give different amounts (${all.map(x => `${CLAUSE[x.item.award].name} ${money(x.item.cents)}`).join(', ')}). Check which one applies and add the loading yourself.` }
  return all.length > 1 ? { ...first, item: { ...first.item, reason: `${first.item.reason} The ${i.awards.slice(1).map(k => `${CLAUSE[k].name} (${CLAUSE[k].clause})`).join(' and ')} gives the same.` } } : first
}
