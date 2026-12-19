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
