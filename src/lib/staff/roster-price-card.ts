/**
 * MB1 PRICED-ROSTER — PHASE 2. THE PUBLISH-MOMENT CARD, AS DATA.
 *
 * Every figure the card shows comes out of here with its TRUST-1 receipt (source, window in the
 * venue clock, computed-at). The view renders what this returns and nothing else, so "a figure
 * without a receipt" is checkable here, without a browser.
 *
 * A figure whose value is unknown carries `value: null`, renders "unknown" and says why. It has no
 * receipt, because no query produced a number to stand behind.
 *
 * Advisory only. Nothing here blocks Publish (D2 parked).
 */
import { formatWindow, type FigureKind, type FigureReceipt } from '@/lib/aria/figure-receipt'
import type { PricedRoster, PricedShift } from './roster-price'
import { AU_AWARD_RATES } from './award-rates'
import { PAY_FLAG_TEXT, type PayFlag } from './award-pay'
import type { AwardKind, UnderpayCheck } from './roster-underpay'
import type { CoverNeed } from './roster-cover'

export interface CardFigure {
  key: string
  label: string
  kind: FigureKind
  value: number | null
  /** Owner-readable rendering: "$1,234.50", "31.2%", "4.0h" — or "unknown". */
  display: string
  /** Present exactly when value is not null. */
  receipt: FigureReceipt | null
  /** Why a value is unknown, or a qualifier on a known one. */
  note: string | null
}

export interface PriceCard {
  week_start: string
  headline: CardFigure[]
  costliest: Array<{ shift: Pick<PricedShift, 'id' | 'staff_name' | 'date' | 'start_hhmm' | 'end_hhmm' | 'hours' | 'overtime_hours' | 'day_type'>; figure: CardFigure }>
  computed_at: string
  /** P3 — advisory pay check. Absent when the caller did not run it. */
  pay_checks?: PayChecks
  /** P4 — leave landing on rostered shifts, with ranked cover. Draft only: nobody is messaged (D3). */
  cover?: CoverNeed[]
  /** FIX-MONEY-1 P8 — what the award engine could not confirm, with how many shifts it affects. */
  pay_flags?: Array<{ flag: PayFlag; text: string; shifts: number }>
}

export interface PayChecks {
  flagged: UnderpayCheck[]
  unknown_count: number
  checked_count: number
  award_name: string
  /** Always shown with the list: what this check is and is not. */
  disclaimer: string
}

export const PAY_CHECK_DISCLAIMER =
  'Compared with the lowest level of the award table Aria holds and the rates on file. It does not know each person\'s classification and is not an award-compliance check.'

export function buildPayChecks(checks: UnderpayCheck[], award: AwardKind): PayChecks {
  return {
    flagged: checks.filter(c => c.status === 'check'),
    unknown_count: checks.filter(c => c.status === 'unknown').length,
    checked_count: checks.filter(c => c.status !== 'unknown').length,
    award_name: AU_AWARD_RATES[award].name,
    disclaimer: PAY_CHECK_DISCLAIMER,
  }
}

export const SRC_WAGES = 'roster draft × pay rate on file (staff_pay_rates, else staff_members.pay_rate_cents) × verified award penalty/overtime rates, never below the award minimum (award-pay.ts)'
export const SRC_FORECAST = 'labour_demand_forecast · adjusted_predicted_revenue'
export const SRC_IDEAL = 'labour_demand_forecast · optimal_labour_cost'
export const SRC_OVERTIME = 'roster draft · hours past 8 per shift'

const money = (cents: number) => (cents < 0 ? '−' : '') + '$' + (Math.abs(cents) / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** A venue-local date (YYYY-MM-DD) as an instant that falls on that same date in Melbourne. */
const middayOf = (date: string) => date + 'T02:00:00.000Z'

export function weekWindow(dates: string[]): string | undefined {
  if (dates.length === 0) return undefined
  const sorted = [...dates].sort()
  return formatWindow(middayOf(sorted[0]), middayOf(sorted[sorted.length - 1])) ?? undefined
}

function fig(
  key: string, label: string, kind: FigureKind, value: number | null,
  source: string, window: string | undefined, computedAt: string, unknownNote: string, note: string | null = null,
): CardFigure {
  if (value == null) return { key, label, kind, value: null, display: 'unknown', receipt: null, note: unknownNote }
  const display = kind === 'money' ? money(value) : kind === 'percent' ? value.toFixed(1) + '%' : value.toFixed(1) + 'h'
  return { key, label, kind, value, display, receipt: { source, window, computedAt, kind }, note }
}

export function buildPriceCard(priced: PricedRoster, weekStart: string, computedAt: string): PriceCard {
  const t = priced.totals
  const dates = priced.days.map(d => d.date)
  const forecastDates = priced.days.filter(d => d.forecast_sales != null).map(d => d.date)
  const win = weekWindow(dates)
  const unknownRates = t.unknown_rate_shifts > 0
    ? t.unknown_rate_shifts + ' shift' + (t.unknown_rate_shifts === 1 ? ' has' : 's have') + ' no pay rate on file'
    : ''
  const partial = t.unknown_rate_shifts > 0 && t.known_cost_cents > 0
    ? unknownRates + '; the shifts with a rate come to ' + money(t.known_cost_cents)
    : unknownRates
  const noForecast = t.forecast_days === 0
    ? 'no sales forecast for these days yet'
    : 'sales forecast covers ' + t.forecast_days + ' of ' + dates.length + ' rostered days'

  const band = t.labour_pct_band
  const headline: CardFigure[] = [
    fig('wage_cost', 'Wage cost this draft', 'money', t.cost_cents, SRC_WAGES, win, computedAt, partial),
    fig('overtime_hours', 'Overtime hours', 'count', t.overtime_hours, SRC_OVERTIME, win, computedAt, ''),
    fig('forecast_sales', 'Forecast sales', 'money', t.forecast_sales == null ? null : Math.round(t.forecast_sales * 100),
      SRC_FORECAST, weekWindow(forecastDates), computedAt, noForecast),
    fig('labour_pct', 'Labour % of forecast sales', 'percent', t.labour_pct,
      'wage cost ÷ ' + SRC_FORECAST, win, computedAt,
      t.cost_cents == null ? partial : noForecast,
      band ? 'likely ' + band.low.toFixed(1) + '–' + band.high.toFixed(1) + '% (forecast error over ' + priced.confidence.history_days + ' days)'
        : 'range unknown: fewer than 7 days of forecast-vs-actual history'),
    fig('delta_vs_ideal', 'Versus forecast-ideal', 'money', t.delta_vs_ideal_cents,
      'wage cost − ' + SRC_IDEAL, win, computedAt,
      t.cost_cents == null ? partial : t.ideal_cost_cents == null ? noForecast : 'unknown'),
  ]

  const costliest = priced.costliest.map(s => ({
    shift: { id: s.id, staff_name: s.staff_name, date: s.date, start_hhmm: s.start_hhmm, end_hhmm: s.end_hhmm, hours: s.hours, overtime_hours: s.overtime_hours, day_type: s.day_type },
    figure: fig('shift_' + s.id, s.staff_name + ' ' + s.date, 'money', s.cost_cents, SRC_WAGES, weekWindow([s.date]), computedAt, 'no pay rate on file'),
  }))

  const flagCounts = new Map<PayFlag, number>()
  for (const s of priced.shifts) for (const f of s.pay_flags ?? []) flagCounts.set(f, (flagCounts.get(f) ?? 0) + 1)
  const pay_flags = [...flagCounts].map(([flag, shifts]) => ({ flag, text: PAY_FLAG_TEXT[flag], shifts }))

  return { week_start: weekStart, headline, costliest, computed_at: computedAt, ...(pay_flags.length ? { pay_flags } : {}) }
}

/** Every figure on the card that shows a number, flattened — what the untraced-figure test walks. */
export function allFigures(card: PriceCard): CardFigure[] {
  return [...card.headline, ...card.costliest.map(c => c.figure)]
}
