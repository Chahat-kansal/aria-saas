/**
 * MB1 PRICED-ROSTER — PHASE 4. SICK-COVER RANKER (DRAFT ONLY).
 *
 * When leave lands on a rostered shift, rank who could cover it: availability first (hard filter),
 * then skill for the shift's role, then the shift's cost at their rate (canonical roster.ts rule via
 * priceShift), then fewest hours already rostered this week. The day's forecast sales ride along as
 * context, so the owner sees how much the gap matters.
 *
 * OUTPUT IS AN OWNER CARD. Nobody is messaged, offered or rostered (D3 parked). If nobody fits, the
 * card says so and names the knock-on (prep and ordering may need to shrink) WITHOUT sizing it —
 * sizing needs a demand-scaled replenishment draft that does not exist (parked, see RUN-MB1.md).
 *
 * Pure.
 */
import { priceShift, type DraftShift } from './roster-price'
import { DEFAULT_AWARD_CONTEXT, shiftWallClock, type AwardContext } from './roster'

export interface LeaveRow { staff_id: string; start_date: string; end_date: string; leave_type: string; status: string }
export interface Unavailability {
  staff_member_id: string
  day_of_week: number | null
  specific_date: string | null
  unavailable_from: string | null
  unavailable_until: string | null
}
export interface CoverStaff { id: string; name: string; skills: string[] }

export interface CoverCandidate {
  staff_member_id: string
  name: string
  skill_match: boolean | null
  cost_cents: number | null
  hours_this_week: number
}

export interface CoverNeed {
  shift_id: string
  absent_staff_member_id: string
  absent_name: string
  date: string
  start_hhmm: string
  end_hhmm: string
  role: string | null
  leave_type: string
  leave_status: string
  forecast_sales: number | null
  candidates: CoverCandidate[]
  /** Present only when nobody fits. Owner-facing, unsized. */
  knock_on: string | null
}

const MAX_CANDIDATES = 3

function hhmm(t: string | null): string | null {
  return t ? t.slice(0, 5) : null
}

/** JS getDay() of a YYYY-MM-DD date (0 = Sunday), the convention staff_availability uses. */
function dow(date: string): number {
  return new Date(date + 'T12:00:00Z').getUTCDay()
}

export function isUnavailable(rows: Unavailability[], staffId: string, date: string, start: string, end: string): boolean {
  return rows.some(r => {
    if (r.staff_member_id !== staffId) return false
    const sameDay = r.specific_date ? r.specific_date === date : r.day_of_week === dow(date)
    if (!sameDay) return false
    const from = hhmm(r.unavailable_from), until = hhmm(r.unavailable_until)
    if (!from && !until) return true // the whole day
    return (from ?? '00:00') < end && (until ?? '23:59') > start
  })
}

function onLeave(leave: LeaveRow[], staffId: string, date: string): LeaveRow | undefined {
  return leave.find(l => l.staff_id === staffId && date >= l.start_date && date <= l.end_date)
}

export function rankCover(
  draft: DraftShift[],
  leave: LeaveRow[],
  staff: CoverStaff[],
  unavailable: Unavailability[],
  /** Base rate per (staff id + '|' + shift id), as the canonical resolver picked it. null = unknown. */
  candidateRates: Record<string, number | null>,
  forecastSalesByDate: Record<string, number | null>,
  /** FIX-MONEY-1 P2 — the business's award + state, so a candidate is costed at the right penalty. */
  ctx: AwardContext = DEFAULT_AWARD_CONTEXT,
  /** FIX-MONEY-1 P8 — staff_members.employment_type by id; missing = unknown → priced at the higher column. */
  employmentByStaff: Record<string, string | null> = {},
): CoverNeed[] {
  const hoursByStaff = new Map<string, number>()
  for (const s of draft) {
    const p = priceShift(s, null, ctx)
    hoursByStaff.set(s.staff_member_id, (hoursByStaff.get(s.staff_member_id) ?? 0) + p.hours)
  }

  const needs: CoverNeed[] = []
  for (const s of draft) {
    // FIX-ROSTER-TZ — leave, availability and the owner-facing times are the venue's wall clock.
    const startWall = shiftWallClock(s.start_time, ctx), endWall = shiftWallClock(s.end_time, ctx)
    const date = startWall.slice(0, 10)
    const l = onLeave(leave, s.staff_member_id, date)
    if (!l) continue
    const start = startWall.slice(11, 16), end = endWall.slice(11, 16)
    const sStart = new Date(s.start_time).getTime(), sEnd = new Date(s.end_time).getTime()

    const candidates: CoverCandidate[] = []
    for (const c of staff) {
      if (c.id === s.staff_member_id) continue
      if (onLeave(leave, c.id, date)) continue
      if (isUnavailable(unavailable, c.id, date, start, end)) continue
      const clash = draft.some(o => o.staff_member_id === c.id
        && new Date(o.start_time).getTime() < sEnd && new Date(o.end_time).getTime() > sStart)
      if (clash) continue
      const rate = candidateRates[c.id + '|' + s.id] ?? null
      const role = (s.role ?? '').trim().toLowerCase()
      candidates.push({
        staff_member_id: c.id,
        name: c.name,
        skill_match: role ? c.skills.some(k => k.trim().toLowerCase() === role) : null,
        cost_cents: priceShift({ ...s, staff_member_id: c.id, staff_name: c.name }, rate, ctx, employmentByStaff[c.id] ?? null).cost_cents,
        hours_this_week: +(hoursByStaff.get(c.id) ?? 0).toFixed(2),
      })
    }

    candidates.sort((a, b) => {
      const sa = a.skill_match === false ? 1 : 0, sb = b.skill_match === false ? 1 : 0
      if (sa !== sb) return sa - sb
      if (a.cost_cents == null && b.cost_cents != null) return 1
      if (b.cost_cents == null && a.cost_cents != null) return -1
      if (a.cost_cents != null && b.cost_cents != null && a.cost_cents !== b.cost_cents) return a.cost_cents - b.cost_cents
      return a.hours_this_week - b.hours_this_week
    })

    needs.push({
      shift_id: s.id,
      absent_staff_member_id: s.staff_member_id,
      absent_name: s.staff_name,
      date, start_hhmm: start, end_hhmm: end,
      role: s.role ?? null,
      leave_type: l.leave_type,
      leave_status: l.status,
      forecast_sales: forecastSalesByDate[date] ?? null,
      candidates: candidates.slice(0, MAX_CANDIDATES),
      knock_on: candidates.length === 0
        ? 'Nobody is free to cover ' + start + '–' + end + '. If it stays uncovered, prep and ordering for ' + date + ' may need to come down; Aria has not sized that.'
        : null,
    })
  }
  return needs
}
