/**
 * MB1 PRICED-ROSTER — the reads behind priceRoster(). Server only. Reads; writes nothing.
 *
 * Forecast: labour_demand_forecast (canonical — see roster-price.ts header and RUN-MB1.md).
 * Rates: resolveHourlyRateCents, the resolver hydrateShiftCosts already uses, so the card prices a
 * shift exactly as saving it would. Its 0 means "nothing on file" and becomes null (unknown).
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadRateBook, resolveHourlyRateCents } from './pay-rates'
import type { DraftShift, ForecastHistoryRow, ForecastHourRow, ShiftRateMap } from './roster-price'
import { type AwardKind, type RateOnFile } from './roster-underpay'
import { awardContextFor, loadEmploymentTypes, loadPayPersons, shiftWallClock, type AwardContext } from './roster'
import { shiftInstant } from './roster-shape'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { partOf } from './time-off'
import { shiftsElsewhere } from './sites'
import { mondayOf } from './schedule-week'
import type { WeekShift } from './week-hours'
import type { CoverStaff, LeaveRow, Unavailability } from './roster-cover'

const HISTORY_DAYS = 56

export interface RosterPriceInputs {
  forecast: ForecastHourRow[]
  history: ForecastHistoryRow[]
  rates: ShiftRateMap
  /** P3 — every pay_rate row on file per staff member (staff_pay_rates). */
  ratesOnFile: Record<string, RateOnFile[]>
  /** P3 — which award table the underpays-nobody check compares against (from businesses.industry). */
  award: AwardKind
  /** FIX-MONEY-1 P2 — award + state (businesses.industry / business_state) every price is computed under. */
  ctx: AwardContext
  /** FIX-MONEY-1 P8 — staff_members.employment_type per staff id (missing = unknown → higher rate). */
  employment: Record<string, string | null>
  /** TEAM-7 — what priceRoster needs to count the week's hours as the pay run does. */
  week: { agreed: Record<string, number | null | undefined>; elsewhere: WeekShift[] }
}

export async function loadRosterPriceInputs(businessId: string, shifts: DraftShift[], today: string, site?: string | null): Promise<RosterPriceInputs> {
  // FIX-ROSTER-TZ — the venue's zone (canonical cached resolver). Forecast rows are venue dates, so the
  // shifts' dates are read on the venue's wall clock, as priceShift now labels them.
  const timezone = await resolveBusinessTimezone(businessId)
  const tzCtx = { timezone }
  const dates = [...new Set(shifts.map(s => shiftWallClock(s.start_time, tzCtx).slice(0, 10)))].sort()
  const since = new Date(new Date(today + 'T00:00:00Z').getTime() - HISTORY_DAYS * 86400_000).toISOString().slice(0, 10)

  const staffIds = [...new Set(shifts.map(s => s.staff_member_id).filter(Boolean))]
  const [forecastQ, historyQ, payRatesQ, bizQ] = await Promise.all([
    dates.length
      ? supabaseAdmin.from('labour_demand_forecast')
        .select('forecast_date,hour_of_day,adjusted_predicted_revenue,optimal_labour_cost')
        .eq('business_id', businessId).in('forecast_date', dates).limit(24 * 14)
      : Promise.resolve({ data: [], error: null }),
    supabaseAdmin.from('labour_demand_forecast')
      .select('forecast_date,adjusted_predicted_revenue,actual_revenue')
      .eq('business_id', businessId).gte('forecast_date', since).lt('forecast_date', today)
      .not('actual_revenue', 'is', null).limit(24 * HISTORY_DAYS),
    staffIds.length
      ? supabaseAdmin.from('staff_pay_rates')
        .select('staff_member_id,rate_type,hourly_rate_cents,applies_to_days,effective_from,effective_until')
        .eq('business_id', businessId).in('staff_member_id', staffIds)
        .lte('effective_from', today).or('effective_until.is.null,effective_until.gte.' + today)
      : Promise.resolve({ data: [], error: null }),
    supabaseAdmin.from('businesses').select('industry, business_state').eq('id', businessId).maybeSingle(),
  ])
  if (forecastQ.error) throw new Error('labour_demand_forecast read failed: ' + forecastQ.error.message)
  if (historyQ.error) throw new Error('labour_demand_forecast history read failed: ' + historyQ.error.message)
  if (payRatesQ.error) throw new Error('staff_pay_rates read failed: ' + payRatesQ.error.message)
  if (bizQ.error) throw new Error('businesses read failed: ' + bizQ.error.message)

  const ratesOnFile: Record<string, RateOnFile[]> = {}
  for (const r of (payRatesQ.data ?? []) as Array<Record<string, unknown>>) {
    const sid = String(r.staff_member_id)
    if (!ratesOnFile[sid]) ratesOnFile[sid] = []
    ratesOnFile[sid].push({
      rate_type: String(r.rate_type),
      hourly_rate_cents: Number(r.hourly_rate_cents) || 0,
      applies_to_days: Array.isArray(r.applies_to_days) ? (r.applies_to_days as number[]) : null,
    })
  }

  const biz = (bizQ.data ?? {}) as { industry?: string | null; business_state?: string | null }
  const ctx = awardContextFor(biz.industry, biz.business_state, timezone)

  // TEAM-7 — everyone's rates in one read. It was two reads a shift, one after the other: about 290 for a 35-person week, each time a shift was moved.
  const rates: ShiftRateMap = {}, book = await loadRateBook(businessId, staffIds, supabaseAdmin)
  for (const s of shifts) {
    if (!s.staff_member_id) { rates[s.id] = null; continue }
    const cents = await resolveHourlyRateCents(businessId, s.staff_member_id, shiftInstant(s.start_time, timezone), shiftWallClock(s.start_time, ctx).slice(11, 16), timezone, undefined, book)
    rates[s.id] = cents > 0 ? cents : null
  }

  const [persons, away] = await Promise.all([loadPayPersons(businessId, staffIds), site && dates.length ? shiftsElsewhere(businessId, mondayOf(dates[0]), timezone, site) : Promise.resolve([])])
  return {
    week: { agreed: Object.fromEntries(Object.entries(persons).map(([id, p]) => [id, p.week_hours])), elsewhere: away.filter(s => s.published) },
    forecast: (forecastQ.data ?? []) as ForecastHourRow[],
    history: (historyQ.data ?? []) as ForecastHistoryRow[],
    rates,
    ratesOnFile,
    award: ctx.award,
    ctx,
    employment: await loadEmploymentTypes(businessId, staffIds),
  }
}

/** Shapes an untrusted draft shift from the client; drops rows that cannot be priced. */
export function toDraftShifts(raw: unknown[]): DraftShift[] {
  const out: DraftShift[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue
    const s = r as Record<string, unknown>
    if (s.absent) continue   // TEAM-5 — nobody is working it, so it costs nothing and covers nothing
    const start = String(s.start_time ?? ''), end = String(s.end_time ?? '')
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(start) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(end)) continue
    out.push({
      id: String(s.id ?? ''),
      staff_member_id: String(s.staff_member_id ?? ''),
      staff_name: String(s.staff_name ?? ''),
      start_time: start,
      end_time: end,
      break_minutes: Number(s.break_minutes) || 0,
      role: s.role == null ? null : String(s.role),
      cost_cents: Number(s.cost_cents) || 0,
    })
  }
  return out
}

/**
 * MB1 P4 — reads for the sick-cover ranker. Only runs the staff/availability/rate reads when an
 * approved or pending leave row actually lands on a draft shift (most weeks: one cheap query).
 */
export async function loadCoverInputs(businessId: string, shifts: DraftShift[]): Promise<{
  leave: LeaveRow[]
  staff: CoverStaff[]
  unavailable: Unavailability[]
  candidateRates: Record<string, number | null>
}> {
  const empty = { leave: [], staff: [], unavailable: [], candidateRates: {} }
  // FIX-ROSTER-TZ — leave dates are venue dates; read each shift's date on the venue's wall clock.
  const timezone = await resolveBusinessTimezone(businessId)
  const tzCtx = { timezone }
  const dateOf = (s: DraftShift) => shiftWallClock(s.start_time, tzCtx).slice(0, 10)
  const dates = [...new Set(shifts.map(dateOf))].sort()
  if (dates.length === 0) return empty

  const leaveQ = await supabaseAdmin.from('staff_leave')
    .select('staff_id,start_date,end_date,leave_type,status,notes')
    .eq('business_id', businessId).in('status', ['approved', 'pending'])
    .lte('start_date', dates[dates.length - 1]).gte('end_date', dates[0])
  if (leaveQ.error) throw new Error('staff_leave read failed: ' + leaveQ.error.message)
  // TEAM-5 — time off for part of a day has already cut the shift back, so what is left needs no cover.
  const leave = ((leaveQ.data ?? []) as Array<Record<string, unknown>>).filter(l => !partOf(l as { start_date: string; end_date: string; notes?: string | null })).map(l => ({
    staff_id: String(l.staff_id), start_date: String(l.start_date), end_date: String(l.end_date),
    leave_type: String(l.leave_type ?? 'leave'), status: String(l.status),
  }))
  const affected = shifts.filter(s => leave.some(l => l.staff_id === s.staff_member_id
    && dateOf(s) >= l.start_date && dateOf(s) <= l.end_date))
  if (affected.length === 0) return { ...empty, leave }

  const [staffQ, availQ] = await Promise.all([
    supabaseAdmin.from('staff_members')
      .select('id,first_name,last_name,staff_member_skills(staff_skills(name))')
      .eq('business_id', businessId).eq('status', 'active').limit(100),
    supabaseAdmin.from('staff_availability')
      .select('*')
      .eq('business_id', businessId),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  if (availQ.error) throw new Error('staff_availability read failed: ' + availQ.error.message)

  const staff: CoverStaff[] = ((staffQ.data ?? []) as Array<Record<string, unknown>>).map(m => ({
    id: String(m.id),
    name: [m.first_name, m.last_name].filter(Boolean).join(' '),
    skills: ((m.staff_member_skills as Array<{ staff_skills: { name: string } | null }> | null) ?? [])
      .map(k => k.staff_skills?.name).filter((n): n is string => Boolean(n)),
  }))

  const candidateRates: Record<string, number | null> = {}
  for (const s of affected) {
    for (const c of staff) {
      if (c.id === s.staff_member_id) continue
      const cents = await resolveHourlyRateCents(businessId, c.id, shiftInstant(s.start_time, timezone), shiftWallClock(s.start_time, tzCtx).slice(11, 16), timezone)
      candidateRates[c.id + '|' + s.id] = cents > 0 ? cents : null
    }
  }
  return { leave, staff, unavailable: (availQ.data ?? []) as Unavailability[], candidateRates }
}
