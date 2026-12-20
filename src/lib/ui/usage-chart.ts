// FIX-MOBILE-2 (20 Dec 2026) — AI usage chart helpers (settings/ai-usage).

/**
 * Y-axis label for a value in cents. Whole dollars only when the chart's top is at least $10;
 * below that, cents matter, so two decimals (the old whole-dollar format printed "$0" four times).
 */
export function centsAxisTick(cents: number, maxCents: number): string {
  const v = Number.isFinite(cents) ? cents : 0
  const dollars = v / 100
  return maxCents >= 1000 ? `$${dollars.toFixed(0)}` : `$${dollars.toFixed(2)}`
}

/** Days that had any priced spend, oldest first. */
export function nonZeroDays<T extends { date: string; cents: number }>(daily: T[]): T[] {
  return daily.filter(d => (Number(d.cents) || 0) > 0)
}

/**
 * FIX-ROUND-5 P6 (phone audit 4, U9) — chart dates in Australian day-month order. Accepts the
 * "MM-DD" the AI-usage view returns and a full "YYYY-MM-DD"; anything else is returned unchanged
 * (never a guessed date). "12-15" → "15/12", "2026-12-07" → "7/12".
 */
export function auDayMonth(v: string | null | undefined): string {
  if (typeof v !== 'string') return ''
  const m = /^(?:\d{4}-)?(\d{2})-(\d{2})$/.exec(v.trim())
  if (!m) return v
  const mo = Number(m[1]), d = Number(m[2])
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return v
  return `${d}/${mo}`
}
