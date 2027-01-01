/**
 * BROKEN-WRITES-1 (B19) — how a no-show is stored.
 *
 * bookings.status allows pending | confirmed | completed | cancelled. 'no_show' is refused, so neither the
 * nightly job nor the owner's own "no show" button ever saved one. A no-show is kept as a cancelled
 * booking whose reason is 'no_show', and every reader goes through bookingStatus() to get it back.
 */
export const NO_SHOW_REASON = 'no_show'

/** The columns that record a no-show. */
export function noShowUpdate(at: Date = new Date()) {
  return { status: 'cancelled', cancellation_reason: NO_SHOW_REASON, cancelled_at: at.toISOString(), updated_at: at.toISOString() }
}

/** The status to show and count: a stored no-show reads as 'no_show', everything else as stored. */
export function bookingStatus(b: { status?: string | null; cancellation_reason?: string | null }): string | null {
  return b.status === 'cancelled' && b.cancellation_reason === NO_SHOW_REASON ? 'no_show' : b.status ?? null
}

/**
 * MS-OFF-SWITCH — may Aria mark no-shows for this day by itself? Only where the shop marked somebody as arrived that day (a booking set to
 * 'completed'). A shop that never marks arrivals would have every guest who came written down as a no-show. Seating a table is not counted:
 * a table forgets who sat at it when it is cleared, and seating it does not say which booking came.
 */
export const dayKey = (businessId: unknown, day: unknown): string => `${String(businessId)}|${String(day).slice(0, 10)}`
export function daysMarked(rows: Array<{ business_id: unknown; booking_date: unknown; status?: unknown }>): Set<string> {
  return new Set(rows.filter(r => r.status === 'completed').map(r => dayKey(r.business_id, r.booking_date)))
}
export interface Unmarked { day: string; bookings: Array<{ id: string; name: string; time: string | null }> }
/** The latest day before today with bookings nobody marked and no arrival recorded, or null. One day at a time: answer it and the one before shows. */
export function latestUnmarked(rows: Array<{ id: unknown; business_id: unknown; booking_date: unknown; booking_time?: unknown; status?: unknown; customer_name?: unknown }>, today: string): Unmarked | null {
  const marked = daysMarked(rows), left = rows.filter(r => r.status === 'confirmed' && String(r.booking_date).slice(0, 10) < today && !marked.has(dayKey(r.business_id, r.booking_date)))
  const day = left.map(r => String(r.booking_date).slice(0, 10)).sort().pop()
  return day ? { day, bookings: left.filter(r => String(r.booking_date).slice(0, 10) === day).map(r => ({ id: String(r.id), name: String(r.customer_name ?? '').trim() || 'No name', time: r.booking_time ? String(r.booking_time).slice(0, 5) : null })) } : null
}

/**
 * MS-BOOK (M198) — the days this guest booked and did not come, newest first. The same person is the same mobile or the same email; a name alone proves nothing. A plain
 * list of dates for staff to read: no score, and nobody is refused because of it.
 */
type Guest = { id: string; customer_phone?: string | null; customer_email?: string | null }
const digits = (p?: string | null) => { const d = (p ?? '').replace(/\D/g, '').replace(/^(?:0061|61|0)/, ''); return d.length >= 8 ? d : null }
const mail = (e?: string | null) => (e ?? '').trim().toLowerCase() || null
export function noShowDates(all: Array<Guest & { booking_date: string; status?: string | null; cancellation_reason?: string | null }>, who: Guest): string[] {
  const p = digits(who.customer_phone), e = mail(who.customer_email); if (!p && !e) return []
  return all.filter(b => b.id !== who.id && (b.status === 'no_show' || bookingStatus(b) === 'no_show') && ((p && digits(b.customer_phone) === p) || (e && mail(b.customer_email) === e))).map(b => String(b.booking_date).slice(0, 10)).sort().reverse()
}
