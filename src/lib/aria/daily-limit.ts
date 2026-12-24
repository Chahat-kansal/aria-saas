/** FEAT-186 (P5) — the owner's daily AI limit: what is typed, and how today's cost is said. */
/** Cents as dollars; under a cent is said, not rounded to nothing. */
export const spentWords = (c: number | null) => (c === null ? 'unknown' : c > 0 && c < 1 ? 'under US$0.01' : 'US$' + (c / 100).toFixed(2))
/** What was typed → whole cents, or a sentence saying what is wrong. Pure. */
export function readLimit(typed: string): { cents: number } | { error: string } {
  const s = typed.trim().replace(/^(us)?\$/i, '')
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return { error: 'Type an amount in US dollars, like 1.50.' }
  const cents = Math.round(Number(s) * 100)
  return cents < 10 || cents > 5000 ? { error: 'Choose an amount from US$0.10 to US$50.' } : { cents }
}
