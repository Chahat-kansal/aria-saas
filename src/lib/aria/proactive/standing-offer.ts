import { describeSchedule } from './schedule'

/**
 * MB4 + G5 — "YOU DO THIS EVERY WEEK". The same question, or the same thing done at the till, on the time clock or in stock, becomes ONE offer to make
 * it a standing check. Spotted by counting, never by a model. It is offered once: a no is kept for good, and so is a yes.
 * Pure. standing-offer-load.ts reads and keeps.
 */
export type Does = { role: 'closer' | 'buyer' | 'roster_keeper'; schedule: string } | { ask: string; schedule: string } | { late: true }
export interface Offer { key: string; /** What was seen, with the count. */ saw: string; /** What would happen. */ offer: string; does: Does }
export const WEEKS = 5
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], SHORT = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const dow = (ymd: string) => new Date(ymd + 'T12:00:00Z').getUTCDay()

/** The weekday it falls on in at least three different weeks, and on no other day as often. Two things on one day count once. */
export function usualDay(days: readonly string[]): { day: number; times: number } | null {
  const by = new Map<number, Set<string>>()
  for (const d of days) by.set(dow(d), (by.get(dow(d)) ?? new Set()).add(d))
  const [a, b] = [...by].sort((x, y) => y[1].size - x[1].size)
  return a && a[1].size >= 3 && a[1].size > (b?.[1].size ?? 0) && a[1].size >= new Set(days).size * 0.6 ? { day: a[0], times: a[1].size } : null
}

export interface Seen { closes: string[]; orders: string[]; rosters: string[]; /** Published shifts with no clock-in. */ missed: string[]; lateOn: boolean; asked: Array<{ text: string; days: string[] }>; /** Roles already working. */ roles: ReadonlySet<string>; prompts: ReadonlySet<string> }

/** Everything worth offering, the most repeated first. `settled` = already answered. */
export function offersFrom(s: Seen, settled: ReadonlySet<string>): Offer[] {
  const out: Array<Offer & { n: number }> = []
  for (const q of s.asked) {
    const days = [...new Set(q.days)]; if (days.length < 3 || s.prompts.has(q.text.toLowerCase())) continue
    const u = usualDay(days), schedule = u ? SHORT[u.day] + '_07:00' : 'daily_07:00'
    out.push({ n: days.length, key: 'ask:' + q.text.toLowerCase().slice(0, 120), saw: `You have asked “${q.text}” on ${days.length} different days in the last ${WEEKS} weeks.`, offer: `Have the answer waiting ${describeSchedule(schedule).toLowerCase()}.`, does: { ask: q.text, schedule } })
  }
  const closes = new Set(s.closes).size
  if (closes >= 10 && !s.roles.has('closer')) out.push({ n: closes, key: 'till:close', saw: `You have counted and closed the till on ${closes} days in the last ${WEEKS} weeks.`, offer: 'Have the day written up each night at 9 pm: takings, refunds, voids and whether the drawer matched.', does: { role: 'closer', schedule: 'daily_21:00' } })
  const o = usualDay(s.orders)
  if (o && !s.roles.has('buyer')) out.push({ n: o.times, key: 'stock:order', saw: `You have made a supplier order on ${o.times} ${DAYS[o.day]}s in the last ${WEEKS} weeks.`, offer: `Have a draft order ready at 7 am each ${DAYS[o.day]}. It is only a draft: nothing is sent.`, does: { role: 'buyer', schedule: SHORT[o.day] + '_07:00' } })
  const r = usualDay(s.rosters)
  if (r && !s.roles.has('roster_keeper')) out.push({ n: r.times, key: 'team:roster', saw: `You have made the roster on ${r.times} ${DAYS[r.day]}s in the last ${WEEKS} weeks.`, offer: `Have next week’s roster drafted at 7 am each ${DAYS[r.day]}. You still check and publish it.`, does: { role: 'roster_keeper', schedule: SHORT[r.day] + '_07:00' } })
  if (s.missed.length >= 3 && !s.lateOn) out.push({ n: s.missed.length, key: 'clock:late', saw: `${s.missed.length} published shifts in the last ${WEEKS} weeks have no clock-in.`, offer: 'Tell your phone when someone has not clocked in, from 10 minutes after they were due.', does: { late: true } })
  return out.filter(x => !settled.has(x.key)).sort((a, b) => b.n - a.n).map(({ n: _n, ...x }) => x)
}
