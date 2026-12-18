/**
 * MB1 PRICED-ROSTER — PHASE 3. UNDERPAYS-NOBODY CHECK (ADVISORY).
 *
 * For each rostered shift: is the hourly rate this roster will pay at least
 *   (a) the lowest level of the award table Aria carries, times that award's multiplier for the
 *       shift's day type (weekday / Saturday / Sunday / public holiday), and
 *   (b) the rate on file for that staff member for that day type, where one exists?
 * A shift below either is flagged "check". Nothing is blocked, nobody is messaged.
 *
 * ⚠ NOT AN AWARD-COMPLIANCE CHECK. Aria does not know each person's classification level, and the
 * award table is a hard-coded snapshot (src/lib/staff/award-rates.ts). Decision #3 / M165 is open:
 * the words "compliant" / "non-compliant" are never produced here.
 *
 * Pure. Unknown pay → status "unknown", never "ok".
 */
import { AU_AWARD_RATES } from './award-rates'
import type { DayType, DraftShift, PricedRoster, PricedShift } from './roster-price'

export type AwardKind = keyof typeof AU_AWARD_RATES

export interface RateOnFile {
  rate_type: string
  hourly_rate_cents: number
  applies_to_days: number[] | null
}

export interface UnderpayCheck {
  shift_id: string
  staff_member_id: string
  staff_name: string
  date: string
  day_type: DayType
  status: 'check' | 'ok' | 'unknown'
  paid_hourly_cents: number | null
  floor_hourly_cents: number
  reasons: string[]
}

const HOSPITALITY = ['cafe', 'café', 'restaurant', 'bakery', 'bar', 'pub', 'hospitality', 'hotel', 'catering', 'takeaway']

export function awardKindFor(industry: string | null | undefined): AwardKind {
  const i = String(industry ?? '').toLowerCase()
  return HOSPITALITY.some(h => i.includes(h)) ? 'hospitality' : 'retail'
}

const DAY_WORDS: Record<DayType, string> = { weekday: 'weekday', saturday: 'Saturday', sunday: 'Sunday', public_holiday: 'public holiday' }

/** Lowest award level × that award's multiplier for the day type, in cents. */
export function awardFloorCents(award: AwardKind, dayType: DayType): number {
  const a = AU_AWARD_RATES[award]
  const base = Math.min(...a.levels.map(l => l.base_hourly))
  return Math.round(base * a.multipliers[dayType] * 100)
}

/**
 * The ordinary-time hourly rate a shift's cost implies. Weekday overtime is charged by roster.ts at
 * 1.5× for 2h then 2×, so the cost is divided by the equivalent ordinary hours — otherwise the
 * overtime premium would hide an underpaid base.
 */
export function paidHourlyCents(costCents: number, p: PricedShift): number | null {
  if (!(costCents > 0) || !(p.hours > 0)) return null
  const equivHours = p.overtime_hours > 0
    ? Math.min(p.hours, 8) + Math.min(p.overtime_hours, 2) * 1.5 + Math.max(p.overtime_hours - 2, 0) * 2
    : p.hours
  return Math.round(costCents / equivHours)
}

function dayIndex(date: string): number {
  return new Date(date + 'T12:00:00Z').getUTCDay()
}

/** The rate on file written specifically for this day type, if any. */
function dayTypeRateOnFile(rates: RateOnFile[], dayType: DayType, date: string): number | null {
  const want = dayType === 'public_holiday' ? 'public_holiday' : dayType === 'weekday' ? null : 'weekend'
  if (!want) return null
  const d = dayIndex(date)
  const hit = rates.find(r => r.rate_type === want && (!r.applies_to_days || r.applies_to_days.length === 0 || r.applies_to_days.includes(d)))
  return hit && hit.hourly_rate_cents > 0 ? hit.hourly_rate_cents : null
}

export function checkUnderpays(
  draft: DraftShift[],
  priced: PricedRoster,
  ratesOnFile: Record<string, RateOnFile[]>,
  award: AwardKind,
): UnderpayCheck[] {
  const byId = new Map(priced.shifts.map(s => [s.id, s]))
  const out: UnderpayCheck[] = []
  for (const d of draft) {
    const p = byId.get(d.id)
    if (!p) continue
    // What this roster records for the shift (saved by hydrateShiftCosts, or carried over by
    // copy-last-week / templates) wins; an unsaved edit (cost 0) falls back to the priced cost.
    const cost = (d.cost_cents ?? 0) > 0 ? (d.cost_cents as number) : (p.cost_cents ?? 0)
    const paid = paidHourlyCents(cost, p)
    const floor = awardFloorCents(award, p.day_type)
    const reasons: string[] = []
    if (paid != null) {
      const day = DAY_WORDS[p.day_type]
      if (paid < floor) {
        reasons.push('pays $' + (paid / 100).toFixed(2) + '/h; the lowest ' + AU_AWARD_RATES[award].name + ' level on a ' + day + ' is $' + (floor / 100).toFixed(2) + '/h')
      }
      const onFile = dayTypeRateOnFile(ratesOnFile[d.staff_member_id] ?? [], p.day_type, p.date)
      if (onFile != null && paid < onFile) {
        reasons.push('pays $' + (paid / 100).toFixed(2) + '/h; the ' + day + ' rate on file is $' + (onFile / 100).toFixed(2) + '/h')
      }
    }
    out.push({
      shift_id: d.id, staff_member_id: d.staff_member_id, staff_name: d.staff_name, date: p.date, day_type: p.day_type,
      status: paid == null ? 'unknown' : reasons.length > 0 ? 'check' : 'ok',
      paid_hourly_cents: paid, floor_hourly_cents: floor, reasons,
    })
  }
  return out
}
