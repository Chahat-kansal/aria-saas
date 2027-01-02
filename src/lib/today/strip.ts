/** M28 STATUS-STRIP — the one line on Home and in the till. Pure: who may see what, and the words. Client-safe. */
export interface Strip {
  /** null = this person may not see takings, or nobody is signed in on the till. */
  sales: { taken: number; count: number; weekday: string; /** null = not enough past days. Never a guess. */ forecast: { amount: number; out_by: number | null; guess: boolean } | null } | null
  /** Could not be read just now. Said, never shown as $0. */
  unread: Array<'sales' | 'delivery' | 'needs'>
  delivery: { supplier: string; date: string; /** Days from the shop's today. Under 0 = late. */ in_days: number; more: number } | null
  /** null = not for this person. */
  needs: Array<{ says: string; href: string }> | null
}
const money = (n: number) => '$' + Math.round(n).toLocaleString('en-AU')
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const weekdayName = (ymd: string) => WD[new Date(ymd + 'T12:00:00Z').getUTCDay()]

export function salesWords(s: Strip): string | null {
  if (!s.sales) return s.unread.includes('sales') ? 'Today’s sales could not be read just now' : null
  const { taken, weekday, forecast: f } = s.sales
  if (!f) return `${money(taken)} today. Not enough past ${weekday}s for a forecast`
  return `${money(taken)} of about ${money(f.amount)} expected today` + (f.guess ? ' (a public holiday, so it may be out)' : f.out_by !== null ? ` (usually out by ${money(f.out_by)})` : '')
}
export function deliveryWords(s: Strip): string {
  if (s.unread.includes('delivery')) return 'Deliveries could not be read just now'
  const d = s.delivery
  if (!d) return 'No delivery on order with a date'
  const when = d.in_days < 0 ? `was due ${-d.in_days === 1 ? 'yesterday' : -d.in_days + ' days ago'} and is not received` : d.in_days === 0 ? 'due today' : d.in_days === 1 ? 'due tomorrow' : d.in_days < 7 ? `due ${weekdayName(d.date)}` : `due in ${d.in_days} days`
  return `${d.supplier} ${when}` + (d.more ? `, and ${d.more} more` : '')
}
export function needsWords(s: Strip): { says: string; href: string | null } | null {
  if (!s.needs) return null
  if (!s.needs.length) return s.unread.includes('needs') ? { says: 'What needs you could not be read just now', href: null } : { says: 'Nothing waiting for you', href: null }
  return { says: s.needs.map(n => n.says).join(', '), href: s.needs[0].href }
}

/**
 * May the person looking see takings? The login decides first; somebody signed in on the till can only take away from it.
 * On a till where nobody is signed in by PIN, the takings stay hidden once the shop has staff who sign in that way.
 */
export function seesTakings(login: boolean, till: { on: boolean; user: string | null; userMay: boolean; hasStaffLogins: boolean }): boolean {
  if (!login) return false
  if (!till.on || till.user === 'owner') return true
  return till.user ? till.userMay : !till.hasStaffLogins
}
