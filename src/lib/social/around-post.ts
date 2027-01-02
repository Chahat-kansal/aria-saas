/** M180b — what the till took in the three full hours after a post, beside the same hours on the same weekday in earlier weeks. PURE. Around it, never because of it. */
export interface AroundDay { date: string; by_hour: Record<number, number> }
export type Around = { ok: true; taken: number; weeks: number; usual: number; low: number; high: number; says: string } | { ok: false; says: string }
const HOURS = 3, WEEKS = 6, MIN = 3
const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], money = (n: number) => '$' + (Number(n) || 0).toFixed(2)
const hr = (h: number) => (h % 24 === 0 ? 'midnight' : h % 24 === 12 ? 'midday' : `${h % 12 || 12} ${h % 24 < 12 ? 'am' : 'pm'}`), add = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10)
export const AROUND_NOTE = 'Other things happen in the same hours, so this does not show what the post did.'

/** `wall` and `now` are the shop's own clock (toAESTWallClock). `days` = completed sales by day, from six weeks before. */
export function aroundPost(wall: Date, now: Date, days: AroundDay[]): Around {
  const from = wall.getUTCHours() + (wall.getUTCMinutes() || wall.getUTCSeconds() ? 1 : 0), day = wall.toISOString().slice(0, 10), by = new Map(days.map(d => [d.date, d.by_hour]))
  if (now.getTime() < Date.parse(day + 'T00:00:00Z') + (from + HOURS) * 36e5) return { ok: false, says: 'Too soon to say: the three hours after it are not over.' }
  const taken = (d: string) => { let t = 0; for (let h = from; h < from + HOURS; h++) t += by.get(h > 23 ? add(d, 1) : d)?.[h % 24] ?? 0; return Math.round(t * 100) / 100 }
  // A day with no sale at all is a day the shop was shut, or had no till yet: nothing to compare with.
  const past: number[] = []; for (let w = 1; w <= WEEKS; w++) { const d = add(day, -7 * w); if (by.has(d)) past.push(taken(d)) }
  const name = DAY[new Date(day + 'T12:00:00Z').getUTCDay()], is = taken(day), span = `${hr(from)} to ${hr(from + HOURS)}`
  if (past.length < MIN) return { ok: false, says: `${money(is)} from ${span} around this post. Too few past ${name}s to compare it with.` }
  let sum = 0; for (const p of past) sum += p
  const usual = Math.round(sum / past.length * 100) / 100, low = Math.min(...past), high = Math.max(...past)
  if (!high && !is) return { ok: false, says: `The shop does not usually sell from ${span}, so there is nothing to compare.` }
  return { ok: true, taken: is, weeks: past.length, usual, low, high, says: `${money(is)} from ${span} around this post. The same hours on the last ${past.length} ${name}s took ${money(usual)} on average, from ${money(low)} to ${money(high)}.` }
}
