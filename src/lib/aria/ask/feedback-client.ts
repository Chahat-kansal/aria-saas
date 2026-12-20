import type { SavedRating } from '@/components/ask-aria-ax/AnswerFeedback'

/**
 * PARITY-FEAT-1 P1 — the thread's saved ratings, keyed by the answer stamp as epoch milliseconds.
 * Postgres returns `…+00:00` while the stored JSON carries `…Z`; comparing parsed instants is what
 * makes a reopened thread find its own ratings. Rows with an unreadable stamp or rating are skipped.
 */
export function ratingsByTs(rows: unknown): Record<string, SavedRating> {
  const out: Record<string, SavedRating> = {}
  if (!Array.isArray(rows)) return out
  for (const r of rows as Array<Record<string, unknown>>) {
    const ms = Date.parse(String(r?.message_ts ?? ''))
    if (Number.isNaN(ms) || (r.rating !== 'up' && r.rating !== 'down')) continue
    out[String(ms)] = {
      rating: r.rating,
      reason_code: typeof r.reason_code === 'string' ? r.reason_code : null,
      reason: typeof r.reason === 'string' ? r.reason : null,
    }
  }
  return out
}
