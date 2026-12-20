// FIX-ROUND-7 P3 (phone audit 5, V11) — zero values were painted in alarm colours: Invoices "Overdue $0"
// (red), BAS "Net GST $0.00" (red), Churn "Lost (90d+) 0" (red), Winback "Revenue attributed A$0" (amber).
// A red 0 tells an owner something is wrong when nothing is. A warning/alarm colour applies only when the
// value is non-zero; a zero (or missing) value is neutral text.
export const ZERO_TONE = 'rgba(255,255,255,0.75)'

export function zeroTone(value: number | null | undefined, color: string, neutral: string = ZERO_TONE): string {
  const n = Number(value)
  return Number.isFinite(n) && n !== 0 ? color : neutral
}
