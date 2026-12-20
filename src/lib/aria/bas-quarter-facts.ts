// FIX-ROUND-8 P5 (phone audit 6, W7) — the BAS "AI Accountant Summary" called the running quarter "the
// quarter ended 31 December 2026" and asked the accountant to confirm a nil return "before lodgement" on
// 20 December, with quarter-to-date figures presented as the quarter. The model was given the period and
// the due date but not TODAY, so "period end in the past" was its only reading (RULE 19: extract the
// missing fact). These lines are computed in code — status, days left, the real due date — and handed to
// the prompt; the BAS page reads the same facts to label quarter-to-date figures.
import { formatAuDate, ymdDiffDays } from '@/lib/date-au'

export type BasQuarterStatus = 'in_progress' | 'ended' | 'not_started'

export interface BasQuarterFacts {
  status: BasQuarterStatus
  /** Calendar days from today to the last day of the quarter (0 on that day; negative once ended). */
  daysToEnd: number
  /** Calendar days from today to the lodgement due date (negative = overdue). */
  daysToDue: number
  /** Fact lines for the handover prompt. */
  promptLines: string[]
  /** One-line owner label for the page, or null when the quarter has ended. */
  pageLabel: string | null
}

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`

/** All dates YYYY-MM-DD, calendar dates (no timezone). `today` = the venue's local date. */
export function basQuarterFacts(i: { periodStart: string; periodEnd: string; due: string; today: string }): BasQuarterFacts {
  const daysToEnd = ymdDiffDays(i.today, i.periodEnd)
  const daysToDue = ymdDiffDays(i.today, i.due)
  const start = formatAuDate(i.periodStart), end = formatAuDate(i.periodEnd)
  const due = formatAuDate(i.due), today = formatAuDate(i.today)
  const lines: string[] = [`Today: ${today}.`]

  if (ymdDiffDays(i.today, i.periodStart) > 0) {
    lines.push(`Quarter status: NOT STARTED — it runs ${start} to ${end}. There are no figures for it yet.`)
    lines.push(`Lodgement: this BAS can only be lodged after the quarter ends on ${end}; it is due by ${due}.`)
    return { status: 'not_started', daysToEnd, daysToDue, promptLines: lines, pageLabel: `This quarter starts on ${start}.` }
  }
  if (daysToEnd >= 0) {
    const left = daysToEnd === 0 ? 'today is its last day' : `${days(daysToEnd)} from today`
    lines.push(`Quarter status: IN PROGRESS — it ends on ${end} (${left}). Every figure below is quarter-to-date (${start} to ${today}), not the final quarter total; sales and costs after today are not in it.`)
    lines.push(`Lodgement: this BAS can only be lodged after the quarter ends on ${end}; it is due by ${due}. Until then the figures are a running estimate for review, not a return to lodge.`)
    return {
      status: 'in_progress', daysToEnd, daysToDue, promptLines: lines,
      pageLabel: `Quarter to date — the quarter ends on ${end} (${daysToEnd === 0 ? 'today' : days(daysToEnd) + ' left'}). Lodge after it ends; due ${due}.`,
    }
  }
  lines.push(`Quarter status: ENDED on ${end}. The figures below are for the full quarter (${start} to ${end}).`)
  lines.push(daysToDue >= 0
    ? `Lodgement: due by ${due} (${days(daysToDue)} from today).`
    : `Lodgement: was due by ${due} — ${days(-daysToDue)} overdue.`)
  return { status: 'ended', daysToEnd, daysToDue, promptLines: lines, pageLabel: null }
}

/** Net GST direction label. Zero is a nil amount, not a refund. */
export function netGstLabel(netGst: number): string {
  if (!Number.isFinite(netGst) || netGst === 0) return ' (nil)'
  return netGst > 0 ? ' (payable)' : ' (refund)'
}
