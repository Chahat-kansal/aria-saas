import { addDaysYmd } from '@/lib/date-au'
import type { FoodCost } from './food-cost'

/**
 * V14 + MB15 — a goal looked at once a week, by code: last week beside the usual week before the goal began, and at most one thing to try. Pure.
 *
 * "Usual" is the four whole weeks before the goal started, so a week is compared with weeks of the same shape. It is always said which weeks those
 * are. Too few of them with sales, and there is no comparison. What can't be measured says why instead of showing a number.
 */
export const BASE_WEEKS = 4
export const MEASURED = ['revenue', 'avg_ticket', 'new_customers', 'food_cost_pct'] as const
export type Measured = (typeof MEASURED)[number]
/** Less is better. */
export const LOWER = new Set<string>(['food_cost_pct', 'waste_cost', 'labour_pct'])

export interface WeekGoal { id: string; title: string; metric: string; target: number | null; start: string; end: string | null; /** What the owner typed as where they started. */ typed: number | null }
export interface Check { on: string; from: string; to: string; value: number | null; usual: number | null; /** Where "usual" comes from, in words. */ usual_is: string | null; better: boolean | null; behind: boolean; why: string | null }
export interface Idea { key: string; title: string; why: string; product?: { id: string; name: string } }

const short = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`
export const mondayOn = (ymd: string): string => addDaysYmd(ymd, -((new Date(ymd + 'T12:00:00Z').getUTCDay() + 6) % 7))
/** The last whole week, Monday to Sunday, and the weeks it is set against. */
export function weeksFor(start: string, today: string): { from: string; to: string; base: Array<[string, string]> } {
  const from = addDaysYmd(mondayOn(today), -7), b = mondayOn(start)
  return { from, to: addDaysYmd(from, 6), base: Array.from({ length: BASE_WEEKS }, (_, i) => [addDaysYmd(b, -7 * (i + 1)), addDaysYmd(b, -7 * i - 1)] as [string, string]) }
}
export const fmt = (metric: string, v: number) => (metric === 'food_cost_pct' ? v.toFixed(1) + '%' : metric === 'new_customers' ? String(Math.round(v)) : '$' + v.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))

/** `base` holds null for a week with no figure. A count of new customers of 0 in a week the shop was open is a figure. */
export function judge(g: WeekGoal, today: string, week: { value: number | null; why: string | null }, base: Array<number | null>): Check {
  const w = weeksFor(g.start, today), known = base.filter((n): n is number => n !== null)
  const out: Check = { on: today, from: w.from, to: w.to, value: null, usual: null, usual_is: null, better: null, behind: false, why: null }
  if (!(MEASURED as readonly string[]).includes(g.metric)) return { ...out, why: week.why ?? 'this is your own measure, so Aria cannot read it from your records' }
  if (w.to < g.start) return { ...out, why: `it has not had a whole week yet. The first one ends on Sunday ${short(addDaysYmd(mondayOn(g.start), 6))}` }
  if (known.length >= 2) { let t = 0; for (const n of known) t += n; out.usual = Math.round((t / known.length) * 100) / 100; out.usual_is = `the ${known.length === BASE_WEEKS ? 'four' : known.length} weeks before you set this goal` }
  else if (g.typed !== null && g.metric !== 'revenue') { out.usual = g.typed; out.usual_is = 'the starting point you typed' }
  if (week.value === null) return { ...out, why: week.why ?? 'there was nothing to count last week' }
  out.value = week.value
  if (out.usual !== null) out.better = LOWER.has(g.metric) ? week.value < out.usual : week.value > out.usual
  const missed = g.target !== null && (g.metric === 'food_cost_pct' ? week.value > g.target : g.metric === 'avg_ticket' ? week.value < g.target : false)
  out.behind = missed || (out.better === false && week.value !== out.usual)
  return out
}

/** The one line the owner reads. */
export function checkLine(g: Pick<WeekGoal, 'metric' | 'target'>, c: Check): string {
  const when = `Week of ${short(c.from)}`
  if (c.value === null) return `${when}: cannot be measured, because ${c.why}.`
  const t = g.target !== null && (g.metric === 'food_cost_pct' || g.metric === 'avg_ticket') ? `, against a target of ${fmt(g.metric, g.target)}` : ''
  return `${when}: ${fmt(g.metric, c.value)}${t}. ` + (c.usual === null ? 'There are not enough earlier weeks with sales to compare it with.' : `Usual is ${fmt(g.metric, c.usual)}, from ${c.usual_is}.`)
}

const DAY = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']
/** One thing to try, from the shop's own figures, or null. It never names a new price, and never promises a result. */
export function ideaFor(g: WeekGoal, c: Check, from: { food?: FoodCost | null; days?: Array<{ date: string; revenue: number }>; top?: { id: string; name: string; sold: number } | null }, refused: ReadonlySet<string>): Idea | null {
  if (!c.behind) return null
  const free = (i: Idea | null) => (i && !refused.has(i.key) ? i : null)
  if (g.metric === 'food_cost_pct' && from.food && g.target !== null) {
    const over = from.food.items.map(i => ({ ...i, over: i.cost - (i.net * g.target!) / 100 })).filter(i => i.net > 0 && i.over > 0 && !refused.has('food:' + i.product_id)).sort((a, b) => b.over - a.over)[0]
    return over ? { key: 'food:' + over.product_id, product: { id: over.product_id, name: over.name }, title: `Look at ${over.name} first`, why: `Last week ${over.name} cost ${((over.cost / over.net) * 100).toFixed(0)}% of what it sold for: $${over.cost.toFixed(2)} of $${over.net.toFixed(2)} before GST, ${Math.round(over.qty)} sold. That is the most over your ${g.target}% of anything you sell. Check its portion, what the supplier charges, or its price.` } : null
  }
  if (g.metric === 'revenue' && from.days) {
    const by = new Map<number, number[]>(); for (const d of from.days) { const n = new Date(d.date + 'T12:00:00Z').getUTCDay(); by.set(n, [...(by.get(n) ?? []), d.revenue]) }
    const avg = (x: number[]) => { let t = 0; for (const n of x) t += n; return t / x.length }
    const days = [...by].filter(([, x]) => x.length >= 3).map(([n, x]) => ({ n, a: avg(x), times: x.length })).sort((a, b) => a.a - b.a)
    if (days.length < 3) return null
    const low = days.find(d => !refused.has('day:' + d.n)), rest = low ? days.filter(d => d !== low) : []
    if (!low || low.a >= avg(rest.map(d => d.a)) * 0.85) return null
    return { key: 'day:' + low.n, title: `Try one thing on ${DAY[low.n]}`, why: `${DAY[low.n]} took $${low.a.toFixed(2)} on average over the last ${low.times}, against $${avg(rest.map(d => d.a)).toFixed(2)} on your other open days. Pick one change for that day only, so next week shows whether it moved.` }
  }
  if (g.metric === 'avg_ticket' && from.top) return free({ key: 'with:' + from.top.id, product: { id: from.top.id, name: from.top.name }, title: `Offer something with every ${from.top.name}`, why: `${from.top.name} is what you sell most: ${Math.round(from.top.sold)} last week. Ask staff to offer one thing with it for a week, and see whether the average sale moves.` })
  return null
}
