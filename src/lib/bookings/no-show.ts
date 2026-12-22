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
