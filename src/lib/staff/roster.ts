import { personFloor, type PayPerson } from './award-rules'
import { readHr } from './person-hr'
import { loadRateBook, resolveHourlyRateCents } from './pay-rates'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { AU_AWARD_RATES, awardDayOf, awardKindFor, awardMultipliers, type AwardDayType, type AwardKind } from './award-rates'
import { auPublicHolidayDates, normaliseAuState, type AuState } from '@/lib/au-public-holidays'
import { weekBefore, type WeekShift } from './week-hours'
import { awardCandidatesFor, localWallClock, priceShiftPay, type PayFlag, type VerifiedAwardKind } from './award-pay'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { shiftInstant } from './roster-shape'
import type { ShiftPart } from './shift-parts'

export interface ShiftEntry {
  id: string
  staff_member_id: string
  staff_name: string
  staff_color: string
  outlet_id: string | null
  area_id: string | null
  area_name: string | null
  role: string | null
  start_time: string
  end_time: string
  break_minutes: number
  hours: number
  cost_cents: number
  notes: string | null
  ai_generated: boolean
  confirmed_by_staff: boolean
  status: 'scheduled' | 'published'
  /** FIX-MONEY-1 P2 — true when the holiday table cannot say whether this day is a public holiday
   *  (past its coverage): cost_cents is then the calendar-day rate and must not be read as known. */
  holiday_unknown?: boolean
  /** FIX-MONEY-1 P8 — what the verified-award engine could not confirm for this shift (see award-pay.ts). */
  pay_flags?: PayFlag[]
  /** TEAM-1 — the staff member's own answer and the jobs on the shift. Only shift-answers.ts carries these over a save. */
  answered_at?: string | null
  declined_at?: string | null
  decline_reason?: string | null
  /** The times staff could see before the owner moved the shift. Cleared when they answer. */
  moved_from?: { start: string; end: string; at: string } | null
  tasks?: ShiftTask[]
  /** start|end as last published to this person, so publishing again only tells people whose shifts changed. */
  told?: string | null
  /** TEAM-3 — when the break is planned to start, 'HH:MM' venue time. Absent = no time planned (break-plan.ts). */
  break_at?: string | null
  /** TEAM-5 — work, break, work, each part with its own area (shift-parts.ts). Only stored when one break and one area do not say it all. */
  parts?: ShiftPart[] | null
  /** TEAM-5 — the owner fixed this one: not moved, given away or redrawn until it is unlocked. */
  locked?: boolean
  /** TEAM-5 — marked absent, or time off covers the shift. Written by the server only. */
  absent?: ShiftAbsent | null
  /** TEAM-5 — why Aria put it there, for the owner only, and the shift it was said about (auto-roster.ts whyOf). */
  why?: string | null
  why_for?: string | null
  /** TEAM-5 — Aria published this week by itself, because the owner switched that on. */
  auto_published?: boolean
  /** TEAM-5 — it came from someone's repeating pattern: person|start|end as filled in. Different from the shift now = someone changed it by hand. */
  pattern?: string | null
}

export interface ShiftAbsent { reason: string; at: string; by: string; /** The staff_leave row that covers it, when time off does. */ leave_id?: string | null }
export interface ShiftTask { id: string; title: string; done_at: string | null; /** The job list it came from (job-lists.ts). Absent = typed for this shift. */ list?: string }

export interface RosterSummary {
  total_hours: number
  total_cost_cents: number
  by_day: Record<string, { hours: number; cost_cents: number; shift_count: number }>
  by_staff: Record<string, { hours: number; cost_cents: number; name: string }>
  conflicts: Array<{ staff_name: string; shift1: string; shift2: string }>
}

export function computeShiftHours(startIso: string, endIso: string, breakMinutes: number): number {
  const diffMs = new Date(endIso).getTime() - new Date(startIso).getTime()
  const totalMinutes = diffMs / 60_000 - (Number(breakMinutes) || 0)
  return Math.max(0, +(totalMinutes / 60).toFixed(2))
}

/** FIX-ROSTER-TZ — `ctx.timezone` (the venue's zone) buckets by_day and labels conflicts on the venue's
 *  wall clock (WageSummary keys by_day by the venue's week dates). Omitted = the timestamp's own clock. */
export function summariseRoster(shifts: ShiftEntry[], ctx: Pick<AwardContext, 'timezone'> = {}): RosterSummary {
  const wall = (iso: string) => localWallClock(iso, ctx.timezone)
  const byDay: Record<string, { hours: number; cost_cents: number; shift_count: number }> = {}
  const byStaff: Record<string, { hours: number; cost_cents: number; name: string }> = {}
  const byStaffShifts: Record<string, ShiftEntry[]> = {}
  const conflicts: Array<{ staff_name: string; shift1: string; shift2: string }> = []
  shifts = shifts.filter(s => !s.absent)   // TEAM-5 — a shift someone is absent from is not worked, paid or double-booked

  for (const s of shifts) {
    const day = wall(s.start_time).slice(0, 10)
    if (!byDay[day]) byDay[day] = { hours: 0, cost_cents: 0, shift_count: 0 }
    byDay[day].hours += s.hours
    byDay[day].cost_cents += s.cost_cents
    byDay[day].shift_count++
    if (!byStaff[s.staff_member_id]) byStaff[s.staff_member_id] = { hours: 0, cost_cents: 0, name: s.staff_name }
    byStaff[s.staff_member_id].hours += s.hours
    byStaff[s.staff_member_id].cost_cents += s.cost_cents
    if (!byStaffShifts[s.staff_member_id]) byStaffShifts[s.staff_member_id] = []
    byStaffShifts[s.staff_member_id].push(s)
  }

  for (const staffShifts of Object.values(byStaffShifts)) {
    const sorted = [...staffShifts].sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime())
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i], b = sorted[i + 1]
      if (new Date(a.end_time) > new Date(b.start_time)) {
        conflicts.push({
          staff_name: a.staff_name,
          shift1: `${wall(a.start_time).slice(11, 16)}–${wall(a.end_time).slice(11, 16)} ${wall(a.start_time).slice(0, 10)}`,
          shift2: `${wall(b.start_time).slice(11, 16)}–${wall(b.end_time).slice(11, 16)} ${wall(b.start_time).slice(0, 10)}`,
        })
      }
    }
  }

  return {
    total_hours: +shifts.reduce((s, x) => s + x.hours, 0).toFixed(2),
    total_cost_cents: shifts.reduce((s, x) => s + x.cost_cents, 0),
    by_day: byDay,
    by_staff: byStaff,
    conflicts,
  }
}

// FIX-MONEY-1 P2 — kept as exports (roster-price.ts, roster-underpay.ts read them) but no longer
// hand-typed copies. The holiday list is the official table (VIC); the multipliers are the award
// table's. History: INTEL-COMPUTE-3 had copied payroll.ts's Sunday 2.00 here; award-rates.ts said
// 1.50 (retail) / 1.75 (hospitality). Both roster and payroll now read award-rates.ts.
export const AU_PUBLIC_HOLIDAYS = new Set(auPublicHolidayDates('VIC'))
/** The retail award's multipliers — the default when a business's award is not passed. Overtime is
 *  the same in both awards. Use penaltyFor(start, award, state) for a business's own rate. */
export const PENALTY_MULTIPLIERS: Record<string, number> = { ...AU_AWARD_RATES.retail.multipliers }

export interface AwardContext {
  /** Legacy two-award table (award-rates.ts) — the underpay check and calculator route still read it. */
  award: AwardKind
  state: AuState
  /** FIX-MONEY-1 P8 — the VERIFIED award(s) that may cover this business; >1 = not confirmed → the higher is paid. */
  awards: VerifiedAwardKind[]
  /** FIX-ROSTER-TZ — the venue's IANA zone (businesses.timezone via resolveBusinessTimezone;
   *  Australia/Melbourne is that resolver's documented fallback). A zoned instant (staff_shifts.start_time
   *  is timestamptz) is read on THIS wall clock, so a 7 am Sunday Melbourne shift is a Sunday — not the
   *  Saturday its UTC timestamp reads as. Omitted = the timestamp's own clock (unchanged behaviour,
   *  the same contract payroll.ts applyPenaltyRates has). */
  timezone?: string | null
}
/** No business known: VIC (what every caller assumed before), and EVERY candidate award — the
 *  engine pays the highest of them and flags "award not confirmed". */
export const DEFAULT_AWARD_CONTEXT: AwardContext = { award: 'retail', state: 'VIC', awards: ['retail', 'hospitality', 'restaurant', 'fast_food'] }

/** The award context of a business — its industry picks the award, business_state the holidays. */
export function awardContextFor(
  industry: string | null | undefined, businessState: string | null | undefined,
  /** FIX-ROSTER-TZ — the venue's zone; see AwardContext.timezone. */
  timezone?: string | null,
): AwardContext {
  const ctx: AwardContext = { award: awardKindFor(industry), state: normaliseAuState(businessState) ?? 'VIC', awards: awardCandidatesFor(industry) }
  if (timezone) ctx.timezone = timezone
  return ctx
}

/** FIX-ROSTER-TZ — a shift instant on the venue's wall clock, 'YYYY-MM-DDTHH:MM'. Naive local strings
 *  and a context with no zone come back as the string's own first 16 characters (the old .slice()). */
export function shiftWallClock(iso: string, ctx: Pick<AwardContext, 'timezone'> = DEFAULT_AWARD_CONTEXT): string {
  return localWallClock(iso, ctx.timezone)
}

/** The shift's day type and penalty multiplier, read from the award table. Day = the shift's local start date. */
export function penaltyFor(startIso: string, ctx: AwardContext = DEFAULT_AWARD_CONTEXT): { multiplier: number; day_type: AwardDayType; holiday_unknown: boolean } {
  const { day_type, holiday_unknown } = awardDayOf(shiftWallClock(startIso, ctx).slice(0, 10), ctx.state)
  return { multiplier: awardMultipliers(ctx.award)[day_type], day_type, holiday_unknown }
}

export function getPenaltyMultiplier(startIso: string, ctx: AwardContext = DEFAULT_AWARD_CONTEXT): number {
  return penaltyFor(startIso, ctx).multiplier
}
export function applyOvertimePenalty(hours: number, baseRateCents: number, multiplier: number): number {
  // Overtime only applies on weekdays (AU Fair Work)
  if (multiplier !== PENALTY_MULTIPLIERS.weekday || hours <= 8) return Math.round(hours * baseRateCents * multiplier)
  const regularPay = 8 * baseRateCents
  const ot1Hours = Math.min(hours - 8, 2)
  const ot2Hours = Math.max(hours - 10, 0)
  return Math.round(regularPay + ot1Hours * baseRateCents * PENALTY_MULTIPLIERS.overtime_1 + ot2Hours * baseRateCents * PENALTY_MULTIPLIERS.overtime_2)
}

/** FIX-MONEY-1 P2 — the business's award + state, read once. A failed read throws (RULE 7) rather
 *  than silently costing the roster under the wrong award. FIX-ROSTER-TZ — plus the venue's zone, from
 *  the canonical cached resolver (no second resolver). */
export async function loadAwardContext(businessId: string): Promise<AwardContext> {
  const [{ data, error }, timezone] = await Promise.all([
    supabaseAdmin.from('businesses').select('industry, business_state').eq('id', businessId).maybeSingle(),
    resolveBusinessTimezone(businessId),
  ])
  if (error) throw new Error('businesses read failed: ' + error.message)
  const b = (data ?? {}) as { industry?: string | null; business_state?: string | null }
  return awardContextFor(b.industry, b.business_state, timezone)
}

/** staff_members.employment_type by id (RULE 7: a failed read throws). Missing = unknown → higher rate. */
export async function loadEmploymentTypes(businessId: string, staffIds: string[]): Promise<Record<string, string | null>> {
  const ids = [...new Set(staffIds.filter(Boolean))]
  if (!ids.length) return {}
  const { data, error } = await supabaseAdmin.from('staff_members')
    .select('id, employment_type').eq('business_id', businessId).in('id', ids)
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return Object.fromEntries(((data ?? []) as Array<{ id: string; employment_type: string | null }>).map(r => [String(r.id), r.employment_type]))
}

/**
 * TEAM-3 — what award-rules.ts needs to know about each person to find their own award minimum: classification level, date of
 * birth, start date, and whether they serve alcohol. Anything missing keeps the adult minimum (RULE 7: a failed read throws).
 */
export async function loadPayPersons(businessId: string, staffIds: string[]): Promise<Record<string, PayPerson>> {
  const ids = [...new Set(staffIds.filter(Boolean))]
  if (!ids.length) return {}
  const { data, error } = await supabaseAdmin.from('staff_members')
    .select('id, employment_type, date_of_birth, start_date, award_classification, custom_fields').eq('business_id', businessId).in('id', ids)
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return Object.fromEntries(((data ?? []) as Array<{ id: string; employment_type: string | null; date_of_birth: string | null; start_date: string | null; award_classification: string | null; custom_fields: unknown }>)
    .map(r => [String(r.id), { employment_type: r.employment_type, date_of_birth: r.date_of_birth, start_date: r.start_date, award_classification: r.award_classification, serves_alcohol: readHr(r.custom_fields).serves_alcohol, week_hours: readHr(r.custom_fields).week_hours }]))
}

/** ROSTER-ONE — rate lookups run this many at a time, so a full week is priced in about a second. */
const RATE_LOOKUPS_AT_ONCE = 20

export async function hydrateShiftCosts(
  shifts: Omit<ShiftEntry, 'cost_cents'>[],
  businessId: string,
  /** ROSTER-ONE — the client for the rate reads. Omitted = the caller's session (unchanged). A cron has no
   *  session, so the scheduler passes the admin client; every read filters on businessId. */
  db?: Parameters<typeof resolveHourlyRateCents>[5],
  /** TEAM-7 — everything these people are on in the week, so hours past 38 (or past what a part-timer agreed) cost overtime, as the pay run pays
   *  them. Left out = each shift stands alone, which is right only for comparing one shift with another. */
  week?: WeekShift[],
  /** TEAM-7 — read everyone's rates once, first (loadRateBook), instead of twice a shift. Needs `db`. */
  once = false,
): Promise<ShiftEntry[]> {
  const ctx = shifts.length ? await loadAwardContext(businessId) : DEFAULT_AWARD_CONTEXT
  const employment = shifts.length ? await loadEmploymentTypes(businessId, shifts.map(s => s.staff_member_id)) : {}
  // TEAM-3 — each person's own award minimum (classification level; a junior rate only when it can be proved).
  const persons = shifts.length ? await loadPayPersons(businessId, shifts.map(s => s.staff_member_id)) : {}
  const book = once && db && shifts.length ? await loadRateBook(businessId, shifts.map(s => s.staff_member_id), db) : undefined
  const priceOne = async (s: Omit<ShiftEntry, 'cost_cents'>): Promise<ShiftEntry> => {
    const hours = computeShiftHours(s.start_time, s.end_time, s.break_minutes)
    // FIX-ROSTER-TZ — the rate on file is picked by the venue's day and time, not UTC's.
    // ROSTER-ONE — stored shifts are naive venue times; new Date() read them as the server's (UTC), so a
    // Saturday 2 pm Melbourne shift was looked up as Sunday 1 am. shiftInstant reads them as the venue's.
    const baseRateCents = await resolveHourlyRateCents(businessId, s.staff_member_id, shiftInstant(s.start_time, ctx.timezone), shiftWallClock(s.start_time, ctx).slice(11, 16), ctx.timezone ?? null, db, book)
    // FIX-MONEY-1 P8 — priced by the verified-award engine: every hour at no less than the award,
    // the higher candidate where anything is unknown. A missing rate keeps the old 0 cost (unchanged
    // contract for a stored roster) and is flagged.
    const pay = priceShiftPay({
      start: s.start_time, end: s.end_time, breakMinutes: s.break_minutes, rateCents: baseRateCents,
      employmentType: employment[s.staff_member_id] ?? null, awards: ctx.awards, state: ctx.state,
      timezone: ctx.timezone ?? null,
      floor: persons[s.staff_member_id] ? personFloor(persons[s.staff_member_id], ctx.awards, shiftWallClock(s.start_time, ctx).slice(0, 10)).floor : undefined,
      week: week ? weekBefore(s, week, ctx.timezone ?? null, { employment_type: employment[s.staff_member_id] ?? null, week_hours: persons[s.staff_member_id]?.week_hours }) : null,
    })
    const cost_cents = baseRateCents > 0 ? pay.cents : 0
    const entry: ShiftEntry = { ...s, hours, cost_cents }
    if (pay.flags.includes('holiday_unknown')) entry.holiday_unknown = true
    if (pay.flags.length) entry.pay_flags = pay.flags
    return entry
  }
  const result: ShiftEntry[] = []
  for (let i = 0; i < shifts.length; i += RATE_LOOKUPS_AT_ONCE) {
    result.push(...await Promise.all(shifts.slice(i, i + RATE_LOOKUPS_AT_ONCE).map(priceOne)))
  }
  return result
}

export async function getActiveStaff(businessId: string) {
  const { data } = await supabaseAdmin.from('staff_members')
    .select('id,first_name,last_name,preferred_name,position,employment_type,status,color,pay_rate_cents,staff_member_skills(skill_id,staff_skills(name,color))')
    .eq('business_id', businessId).eq('status', 'active').order('first_name')
  return data ?? []
}
