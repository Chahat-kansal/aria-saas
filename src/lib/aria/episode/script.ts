/** GAPS-1 (#42) — the words of the daily minute. Pure: facts in, sentences out. A fact that could not be read is
 *  said to be unknown, or left out where silence is not misleading; no model writes any of it. */
export interface EpisodeFacts {
  name: string | null; dayName: string; yesterdayName: string
  yesterday: { revenue: number; sales: number } | null
  lastWeek: { revenue: number; sales: number } | null
  low: { count: number; names: string[] } | null
  bookings: number | null
  waiting: { total: number; first: string | null } | null
}
const spoken = (n: number) => (n >= 100 ? '$' + Math.round(n).toLocaleString('en-AU') : '$' + n.toFixed(2))
const n = (c: number, one: string, many = one + 's') => c + ' ' + (c === 1 ? one : many)

export function episodeLines(f: EpisodeFacts): string[] {
  const out = ['Good morning' + (f.name ? ', ' + f.name : '') + '. Here’s your ' + f.dayName + '.']
  if (!f.yesterday) out.push('I couldn’t read yesterday’s sales, so I won’t guess at them.')
  else if (f.yesterday.sales === 0) out.push('Nothing went through the till on ' + f.yesterdayName + '.')
  else {
    let s = f.yesterdayName + ' took ' + spoken(f.yesterday.revenue) + ' from ' + n(f.yesterday.sales, 'sale') + '.'
    if (f.lastWeek && f.lastWeek.sales > 0) {
      const d = f.yesterday.revenue - f.lastWeek.revenue
      s += Math.abs(d) < Math.max(1, f.lastWeek.revenue * 0.02) ? ' That’s about the same as the ' + f.yesterdayName + ' before.' : ' That’s ' + spoken(Math.abs(d)) + (d > 0 ? ' more' : ' less') + ' than the ' + f.yesterdayName + ' before.'
    }
    out.push(s)
  }
  if (f.low) out.push(f.low.count === 0 ? 'Nothing you track is running low.' : n(f.low.count, 'item is', 'items are') + ' at or below the level you set' + (f.low.names.length ? ', including ' + f.low.names.join(' and ') : '') + '.')
  if (f.bookings !== null && f.bookings > 0) out.push('You have ' + n(f.bookings, 'booking') + ' today.')
  if (f.waiting) out.push(f.waiting.total === 0 ? 'Nothing is waiting on you.' : n(f.waiting.total, 'decision is', 'decisions are') + ' waiting on you' + (f.waiting.first ? '. The first: ' + f.waiting.first.replace(/[.!]+$/, '') : '') + '.')
  out.push('That’s your minute.')
  return out
}
