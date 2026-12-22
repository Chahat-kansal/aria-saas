/**
 * PAY-TAX-1 — tax to withhold and super to pay, from the ATO's own schedules. Pure.
 *
 * PAYG: Schedule 1 "Statement of formulas for calculating amounts to be withheld" (NAT 1004), payments made from
 * 1 July 2026, read at ato.gov.au on 23 Dec 2026. y = a·x − b, where x is whole weekly dollars plus 99 cents and y is
 * rounded to the dollar. pay-tax.test.ts checks it against the schedule's own sample amounts.
 * ⚠ The coefficients change on 1 July. Add the new table when the ATO publishes it; WITHHOLDING_FROM says which this is.
 * Not covered: study loans, foreign residents, Medicare variations, no TFN (47%).
 */
export const WITHHOLDING_FROM = '2026-07-01'

type Row = readonly [below: number, a: number, b: number]
/** Tax-free threshold NOT claimed. */
const SCALE_1: readonly Row[] = [[188, 0.15, 0.15], [371, 0.2084, 11.0185], [515, 0.179, 0.1066], [932, 0.3227, 74.1674], [2246, 0.32, 71.6508], [3303, 0.39, 228.8816], [Infinity, 0.47, 493.1893]]
/** Tax-free threshold claimed. */
const SCALE_2: readonly Row[] = [[362, 0, 0], [538, 0.15, 54.3462], [673, 0.25, 108.2135], [721, 0.17, 54.3473], [865, 0.179, 60.8377], [1282, 0.3227, 185.1935], [2596, 0.32, 181.7319], [3653, 0.39, 363.4627], [Infinity, 0.47, 655.7704]]

const wholePlus99 = (dollars: number) => Math.floor(dollars + 1e-9) + 0.99

function weekly(dollars: number, claimed: boolean): number {
  if (!(dollars > 0)) return 0
  const x = wholePlus99(dollars)
  const [, a, b] = (claimed ? SCALE_2 : SCALE_1).find(([below]) => x < below)!
  return Math.max(0, Math.round(a * x - b))
}

/** Cents to withhold from one pay. */
export function withholdingCents(grossCents: number, frequency: string, taxFreeThresholdClaimed: boolean): number {
  const g = (Number(grossCents) || 0) / 100
  if (frequency === 'fortnightly') return weekly(g / 2, taxFreeThresholdClaimed) * 2 * 100
  if (frequency === 'monthly') {
    const m = Math.round(g * 100) % 100 === 33 ? g + 0.01 : g
    return Math.round((weekly((m * 3) / 13, taxFreeThresholdClaimed) * 13) / 3) * 100
  }
  return weekly(g, taxFreeThresholdClaimed) * 100
}

/** Super guarantee by the date the pay is MADE (ATO table 21): 12% from 1 July 2025, the last legislated rise. */
export function superGuaranteePct(payDate: string = new Date().toISOString().slice(0, 10)): number {
  return payDate >= '2025-07-01' ? 12 : payDate >= '2024-07-01' ? 11.5 : 11
}

/** What to pay this person: their own rate when it is higher, never less than the law. */
export function superRateFor(saved: unknown, payDate?: string): number {
  return Math.max(Number(saved) || 0, superGuaranteePct(payDate))
}
