/**
 * TEAM-7 (bar 24) — one person's pay for the hours on a pay run, split by type. Pure.
 *
 * Each shift's lines come from the award engine (award-pay.ts priceShiftPay().lines) and already add up to that shift's
 * pay to the cent. Here the shifts of one person are put together: lines of the same type, day, rate and reason become one
 * line with the hours and cents added. Nothing is priced again, so the lines add up to the person's wages for the run.
 *
 * WHERE IT IS KEPT: on the person's line inside payroll_runs.line_items (an existing JSON column), written when the run is
 * made. It is NOT worked out again when the run is opened: a timesheet or a rate can change after a run is made, and a
 * pay slip must show what the run actually paid. A run made before this has no split, and the screen says so.
 */
import { PAY_LINE_LABEL, type PayLine, type PayLineType } from './award-pay'

/** `timesheet_higher`: the timesheets had already recorded more than the engine works out; the higher figure is paid and this line is the difference. */
export type RunPayLineType = PayLineType | 'timesheet_higher'
export interface RunPayLine extends Omit<PayLine, 'type'> { type: RunPayLineType; label: string; /** How many shifts this line gathers. */ shifts: number }

export const RUN_PAY_LINE_LABEL: Record<RunPayLineType, string> = { ...PAY_LINE_LABEL, timesheet_higher: 'Recorded on the timesheets above the award working' }
const ORDER: RunPayLineType[] = ['ordinary', 'evening', 'early_morning', 'saturday', 'sunday', 'public_holiday', 'overtime', 'minimum_shift', 'missed_meal', 'timesheet_higher']

/** The lines of each of one person's shifts → one list for the run. `paidCents` is what the run pays for the hours (never less than the lines). */
export function mergePayLines(perShift: PayLine[][], paidCents?: number): RunPayLine[] {
  const groups = new Map<string, RunPayLine>()
  for (const shift of perShift) {
    const seen = new Set<string>()
    for (const l of shift) {
      const key = [l.type, l.day, l.rate_cents, l.multiplier ?? 'unknown', l.flat_cents, l.award, l.employment, l.reason].join('|')
      const g = groups.get(key)
      if (!g) groups.set(key, { ...l, label: RUN_PAY_LINE_LABEL[l.type], shifts: 1 })
      else {
        g.hours = +(g.hours + l.hours).toFixed(4); g.cents += l.cents
        // Unknown on any shift = unknown for the line: a part of it could not be said.
        g.casual_loading_cents = g.casual_loading_cents == null || l.casual_loading_cents == null ? null : g.casual_loading_cents + l.casual_loading_cents
        if (!seen.has(key)) g.shifts++
      }
      seen.add(key)
    }
  }
  const out = [...groups.values()].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || b.cents - a.cents)
  const sum = out.reduce((s, l) => s + l.cents, 0)
  if (paidCents != null && paidCents > sum) {
    const more = paidCents - sum
    out.push({
      type: 'timesheet_higher', label: RUN_PAY_LINE_LABEL.timesheet_higher, day: 'weekday', hours: 0, rate_cents: 0, multiplier: null, flat_cents: 0, cents: more,
      reason: `The timesheets had already recorded $${(more / 100).toFixed(2)} more for these hours than the award working above comes to. The higher figure is paid, and this line is the difference. Why the timesheets say more is unknown to Aria: check them.`,
      award: out[0]?.award ?? 'retail', employment: out[0]?.employment ?? 'ft_pt', casual_loading_cents: null, junior: false, raised_to_award_minimum: false, shifts: 0,
    })
  }
  return out
}

/** What a screen or a pay slip shows for one line: "7.5 h at $32.10" (or no hours, for a line that is only dollars). */
export function payLineWords(l: Pick<RunPayLine, 'hours' | 'rate_cents' | 'type'>): string {
  if (l.type === 'timesheet_higher' || !(l.hours > 0)) return ''
  return `${+l.hours.toFixed(2)} h at $${(l.rate_cents / 100).toFixed(2)}`
}
