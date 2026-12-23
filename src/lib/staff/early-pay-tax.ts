/**
 * TEAM-3 — the tax to hold back from what someone has earned and not yet been paid, for early pay. Pure.
 *
 * Unpaid hours can run over more than one pay. Tax is withheld from each pay by itself (ATO Schedule 1), and the scale rises
 * with the size of the pay, so three weeks taxed as one week's pay came out far too high. Each shift is put in the pay it
 * belongs to, each pay is taxed alone, and the amounts are added.
 */
import { addDaysYmd, ymdDiffDays } from '@/lib/date-au'
import { withholdingCents } from './pay-tax'
import { mondayOf } from './schedule-week'

export interface EarnedShift { date: string; cents: number }
/**
 * The first day of the pay a date falls in. Weeks and fortnights follow on from the last approved run when there is one.
 * Without one, weeks start on Monday and fortnights count from the Monday of the earliest unpaid shift: an estimate, and it
 * only decides how tax is split, never what anyone is paid. Monthly pays are calendar months.
 */
export function payStart(date: string, frequency: string, lastRunEnd: string | null, earliest: string): string {
  if (frequency === 'monthly') return date.slice(0, 8) + '01'
  const len = frequency === 'fortnightly' ? 14 : 7, from = lastRunEnd ? addDaysYmd(lastRunEnd, 1) : mondayOf(earliest)
  return addDaysYmd(from, Math.floor(ymdDiffDays(from, date) / len) * len)
}
export function taxByPeriod(shifts: EarnedShift[], frequency: string, taxFreeThreshold: boolean, lastRunEnd: string | null): number {
  if (!shifts.length) return 0
  const earliest = shifts.reduce((m, s) => (s.date < m ? s.date : m), shifts[0].date), pays = new Map<string, number>()
  for (const s of shifts) { const k = payStart(s.date, frequency, lastRunEnd, earliest); pays.set(k, (pays.get(k) ?? 0) + s.cents) }
  return [...pays.values()].reduce((t, gross) => t + withholdingCents(gross, frequency, taxFreeThreshold), 0)
}
