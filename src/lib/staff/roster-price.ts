/**
 * MB1 PRICED-ROSTER — PHASE 1. THE ROSTER COSTS ITSELF BEFORE IT IS PUBLISHED.
 *
 * Pure. Reads nothing, writes nothing. The route loads the inputs; this prices them.
 *
 * WHICH COST RULE: the verified-award engine, `award-pay.ts` `priceShiftPay` (FIX-MONEY-1 P8) — the
 * same engine payroll.ts pays with, so the preview and the pay run cannot disagree. This file never carries its own multipliers: a second
 * copy is exactly the "N copies drift" pattern (RULE 16 #4).
 *
 * WHICH FORECAST: `labour_demand_forecast`, written by `labour-optimisation-agent.ts`. The other
 * rostering engine, `aria/agents/rostering-agent.ts`, has no forecast of its own — it hands raw
 * day/hour sale averages (bucketed in server time, `status != 'voided'`) to an LLM prompt. The
 * persisted, venue-hour, `status = 'completed'` forecast is the only one anything else reads
 * (api/agents/labour/forecast, proposal-council), so it is the canonical one. See RUN-MB1.md.
 *
 * GROUNDING-TEETH: an unknown pay rate is `null` here and "unknown" on screen — never $0. A day
 * with no forecast rows has no labour % — never 0 %. A total that includes an unknown-rate shift
 * is itself unknown; the known part is reported beside it, labelled as partial.
 */
import { computeShiftHours, DEFAULT_AWARD_CONTEXT, PENALTY_MULTIPLIERS, penaltyFor, shiftWallClock, type AwardContext } from './roster'
import { priceShiftPay, type PayFlag, type VerifiedAwardKind } from './award-pay'
import { weekBefore, type WeekShift, type WeekSoFar } from './week-hours'

export interface DraftShift {
  id: string
  staff_member_id: string
  staff_name: string
  start_time: string
  end_time: string
  break_minutes: number
  role?: string | null
  /** What the draft itself records (hydrateShiftCosts on save). 0 on an unsaved edit. */
  cost_cents?: number
}

/** Base hourly rate per SHIFT id, as the canonical resolver picked it for that shift's day/time. null = unknown. */
export type ShiftRateMap = Record<string, number | null>

export interface ForecastHourRow {
  forecast_date: string
  hour_of_day: number
  adjusted_predicted_revenue: number | null
  optimal_labour_cost: number | null
}

export interface ForecastHistoryRow {
  forecast_date: string
  adjusted_predicted_revenue: number | null
  actual_revenue: number | null
}

export type DayType = 'weekday' | 'saturday' | 'sunday' | 'public_holiday'

export interface PricedShift {
  id: string
  staff_member_id: string
  staff_name: string
  date: string
  start_hhmm: string
  end_hhmm: string
  hours: number
  day_type: DayType
  multiplier: number
  base_rate_cents: number | null
  cost_cents: number | null
  overtime_hours: number
  /** FIX-MONEY-1 P2 — the holiday table cannot say whether this date is a public holiday (past its
   *  coverage), so the penalty is unknown and cost_cents is null. */
  holiday_unknown?: boolean
  /** FIX-MONEY-1 P8 — what the verified-award engine could not confirm (employment type, award, …). */
  pay_flags?: PayFlag[]
}

export interface Band { low: number; high: number }

export interface PricedDay {
  date: string
  hours: number
  shift_count: number
  overtime_hours: number
  cost_cents: number | null
  known_cost_cents: number
  unknown_rate_shifts: number
  forecast_sales: number | null
  labour_pct: number | null
  labour_pct_band: Band | null
  ideal_cost_cents: number | null
}

export interface PricedRoster {
  shifts: PricedShift[]
  days: PricedDay[]
  totals: {
    hours: number
    overtime_hours: number
    cost_cents: number | null
    known_cost_cents: number
    unknown_rate_shifts: number
    forecast_sales: number | null
    forecast_days: number
    labour_pct: number | null
    labour_pct_band: Band | null
    ideal_cost_cents: number | null
    delta_vs_ideal_cents: number | null
  }
  /** The 3 costliest known-cost shifts, most expensive first. */
  costliest: PricedShift[]
  confidence: { history_days: number; mape: number | null }
}

/** Fewer days of forecast-vs-actual than this and the band is unknown rather than a guess. */
export const MIN_HISTORY_DAYS = 7

/** Retail-award reverse lookup, kept for callers. priceShift no longer uses it: under the
 *  hospitality award Sunday is 1.75, which this would read back as 'weekday'. Use penaltyFor(). */
export function dayTypeOf(multiplier: number): DayType {
  if (multiplier === PENALTY_MULTIPLIERS.public_holiday) return 'public_holiday'
  if (multiplier === PENALTY_MULTIPLIERS.sunday) return 'sunday'
  if (multiplier === PENALTY_MULTIPLIERS.saturday) return 'saturday'
  return 'weekday'
}

/** Overtime hours under the same rule applyOvertimePenalty charges: weekday shifts past 8h. */
export function overtimeHoursOf(hours: number, multiplier: number): number {
  if (multiplier !== PENALTY_MULTIPLIERS.weekday || hours <= 8) return 0
  return +(hours - 8).toFixed(2)
}

export function priceShift(
  s: DraftShift, baseRateCents: number | null, ctx: AwardContext = DEFAULT_AWARD_CONTEXT,
  employmentType: string | null = null,
  /** TEAM-3 — this person's own award minimum per candidate award (award-rules.personFloor). Omitted = the lowest adult level. */
  floor?: Partial<Record<VerifiedAwardKind, number>>,
  /** TEAM-7 — what they are already down for this week (week-hours.weekBefore). */
  week?: WeekSoFar | null,
): PricedShift {
  const hours = computeShiftHours(s.start_time, s.end_time, s.break_minutes)
  const pen = penaltyFor(s.start_time, ctx)
  const rate = baseRateCents != null && Number.isFinite(baseRateCents) && baseRateCents > 0 ? baseRateCents : null
  // FIX-MONEY-1 P8 — the cost is the verified-award engine's (award-pay.ts): every hour at no less
  // than the award for this person's employment type, the higher candidate where anything is
  // unknown, each flagged. An unknown RATE still leaves the cost unknown here (the card says so).
  const pay = priceShiftPay({
    start: s.start_time, end: s.end_time, breakMinutes: s.break_minutes, rateCents: rate,
    employmentType, awards: ctx.awards, state: ctx.state, timezone: ctx.timezone ?? null, floor, week,
  })
  // FIX-ROSTER-TZ — the date and times the owner sees are the venue's wall clock, not a UTC slice.
  const startWall = shiftWallClock(s.start_time, ctx), endWall = shiftWallClock(s.end_time, ctx)
  return {
    id: s.id,
    staff_member_id: s.staff_member_id,
    staff_name: s.staff_name,
    date: startWall.slice(0, 10),
    start_hhmm: startWall.slice(11, 16),
    end_hhmm: endWall.slice(11, 16),
    hours,
    day_type: pen.day_type,
    multiplier: pen.multiplier,
    base_rate_cents: rate,
    cost_cents: rate != null ? pay.cents : null,
    // The engine pays overtime on any day past 8 hours (higher than weekday-only), so this counts it so.
    // TEAM-7 — and past the week's ordinary hours, which only the engine knows.
    overtime_hours: +Math.max(0, hours - 8, pay.lines.filter(l => l.type === 'overtime').reduce((t, l) => t + l.hours, 0)).toFixed(2),
    ...(pen.holiday_unknown ? { holiday_unknown: true } : {}),
    ...(pay.flags.length ? { pay_flags: pay.flags } : {}),
  }
}

/**
 * Day-level mean absolute percentage error of the forecast against what actually sold.
 * null below MIN_HISTORY_DAYS — a band from three days would be decoration, not confidence.
 */
export function forecastMape(history: ForecastHistoryRow[]): { history_days: number; mape: number | null } {
  const byDay = new Map<string, { pred: number; act: number }>()
  for (const r of history) {
    if (r.actual_revenue == null || r.adjusted_predicted_revenue == null) continue
    const cur = byDay.get(r.forecast_date) ?? { pred: 0, act: 0 }
    cur.pred += Number(r.adjusted_predicted_revenue) || 0
    cur.act += Number(r.actual_revenue) || 0
    byDay.set(r.forecast_date, cur)
  }
  const errs: number[] = []
  for (const d of byDay.values()) if (d.pred > 0) errs.push(Math.abs(d.act - d.pred) / d.pred)
  if (errs.length < MIN_HISTORY_DAYS) return { history_days: errs.length, mape: null }
  return { history_days: errs.length, mape: +(errs.reduce((a, b) => a + b, 0) / errs.length).toFixed(4) }
}

function pct(costCents: number, sales: number): number {
  return +((costCents / 100) / sales * 100).toFixed(1)
}

function band(costCents: number | null, sales: number | null, mape: number | null): Band | null {
  if (costCents == null || sales == null || sales <= 0 || mape == null || mape >= 1) return null
  return { low: pct(costCents, sales * (1 + mape)), high: pct(costCents, sales * (1 - mape)) }
}

export function priceRoster(
  draft: DraftShift[],
  forecast: ForecastHourRow[],
  rates: ShiftRateMap,
  history: ForecastHistoryRow[] = [],
  ctx: AwardContext = DEFAULT_AWARD_CONTEXT,
  /** FIX-MONEY-1 P8 — staff_members.employment_type by staff id. Missing = unknown → the higher rate, flagged. */
  employmentByStaff: Record<string, string | null> = {},
  /** TEAM-3 — each person's own award minimum by staff id, per shift date (see roster-price-load). */
  floorOf?: (s: DraftShift) => Partial<Record<VerifiedAwardKind, number>> | undefined,
  /** TEAM-7 — agreed hours a week by staff id, and published shifts the same people have at another site (roster-price-load). */
  week: { agreed?: Record<string, number | null | undefined>; elsewhere?: WeekShift[] } = {},
): PricedRoster {
  const all = [...draft, ...(week.elsewhere ?? [])]
  const shifts = draft.map(s => priceShift(s, rates[s.id] ?? null, ctx, employmentByStaff[s.staff_member_id] ?? null, floorOf?.(s),
    weekBefore(s, all, ctx.timezone ?? null, { employment_type: employmentByStaff[s.staff_member_id] ?? null, week_hours: week.agreed?.[s.staff_member_id] })))
  const confidence = forecastMape(history)

  const fByDay = new Map<string, { sales: number; ideal: number; idealKnown: boolean }>()
  for (const f of forecast) {
    const cur = fByDay.get(f.forecast_date) ?? { sales: 0, ideal: 0, idealKnown: true }
    cur.sales += Number(f.adjusted_predicted_revenue) || 0
    if (f.optimal_labour_cost == null) cur.idealKnown = false
    else cur.ideal += Number(f.optimal_labour_cost) || 0
    fByDay.set(f.forecast_date, cur)
  }

  const dates = [...new Set(shifts.map(s => s.date))].sort()
  const days: PricedDay[] = dates.map(date => {
    const ds = shifts.filter(s => s.date === date)
    const unknown = ds.filter(s => s.cost_cents == null).length
    const known = ds.reduce((a, s) => a + (s.cost_cents ?? 0), 0)
    const cost = unknown > 0 ? null : known
    const f = fByDay.get(date)
    const sales = f && f.sales > 0 ? +f.sales.toFixed(2) : null
    return {
      date,
      hours: +ds.reduce((a, s) => a + s.hours, 0).toFixed(2),
      shift_count: ds.length,
      overtime_hours: +ds.reduce((a, s) => a + s.overtime_hours, 0).toFixed(2),
      cost_cents: cost,
      known_cost_cents: known,
      unknown_rate_shifts: unknown,
      forecast_sales: sales,
      labour_pct: cost != null && sales != null ? pct(cost, sales) : null,
      labour_pct_band: band(cost, sales, confidence.mape),
      ideal_cost_cents: f && f.idealKnown ? Math.round(f.ideal * 100) : null,
    }
  })

  const unknownTotal = shifts.filter(s => s.cost_cents == null).length
  const knownTotal = shifts.reduce((a, s) => a + (s.cost_cents ?? 0), 0)
  const costTotal = unknownTotal > 0 ? null : knownTotal
  // Week sales/ideal only when EVERY rostered day has a forecast — a partial week's sales against
  // a full week's wages would overstate labour %.
  const allForecast = days.length > 0 && days.every(d => d.forecast_sales != null)
  const salesTotal = allForecast ? +days.reduce((a, d) => a + (d.forecast_sales ?? 0), 0).toFixed(2) : null
  const allIdeal = days.length > 0 && days.every(d => d.ideal_cost_cents != null)
  const idealTotal = allIdeal ? days.reduce((a, d) => a + (d.ideal_cost_cents ?? 0), 0) : null

  return {
    shifts,
    days,
    totals: {
      hours: +shifts.reduce((a, s) => a + s.hours, 0).toFixed(2),
      overtime_hours: +shifts.reduce((a, s) => a + s.overtime_hours, 0).toFixed(2),
      cost_cents: costTotal,
      known_cost_cents: knownTotal,
      unknown_rate_shifts: unknownTotal,
      forecast_sales: salesTotal,
      forecast_days: days.filter(d => d.forecast_sales != null).length,
      labour_pct: costTotal != null && salesTotal != null && salesTotal > 0 ? pct(costTotal, salesTotal) : null,
      labour_pct_band: band(costTotal, salesTotal, confidence.mape),
      ideal_cost_cents: idealTotal,
      delta_vs_ideal_cents: costTotal != null && idealTotal != null ? costTotal - idealTotal : null,
    },
    costliest: shifts.filter(s => s.cost_cents != null)
      .sort((a, b) => (b.cost_cents as number) - (a.cost_cents as number))
      .slice(0, 3),
    confidence,
  }
}
