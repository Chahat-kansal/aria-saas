/**
 * FIX-SAFETY-1 PHASE 5 — the top half of /dashboard/settings/ai-usage (month-to-date vs budget).
 *
 * The route behind it read `aria_ai_calls` with `.gt('cost_usd_cents', 0)`, so a call whose cost was
 * never recorded (NULL) and a call that cost under one cent (stored as 0 — the column is WHOLE US
 * cents) both vanished, and the page then labelled the US-cent sums "A$". Same ledger facts as
 * usage-breakdown.ts (PARITY-15A), applied here:
 *   · NULL cost  → counted as UNKNOWN, never as 0 (GROUNDING-TEETH).
 *   · 0¢ with tokens → "under 1¢, recorded as 0¢" — not free, not re-priced from tokens.
 *   · The amounts are US cents. No exchange rate is stored anywhere, so nothing is converted to A$.
 *
 * Pure: the route reads rows, this shapes them.
 */

export interface MonthUsageRow {
  agent_key: string | null
  cost_usd_cents: number | null
  input_tokens: number | null
  output_tokens: number | null
  created_at: string
}

export interface MonthUsageDay { date: string; cents: number; unknown_calls: number; sub_cent_calls: number }
export interface MonthUsageFeature { feature: string; cents: number; unknown_calls: number; sub_cent_calls: number }

export interface MonthUsageView {
  currency: 'USD'
  /** last 30 days, oldest first, `MM-DD` (the shape the chart already used) */
  daily: MonthUsageDay[]
  /** this calendar month, by feature, most expensive first */
  by_feature: MonthUsageFeature[]
  unknown_cost_calls_this_month: number
  sub_cent_calls_this_month: number
  unknown_cost_calls_30d: number
}

type CostKind = 'unknown' | 'sub_cent' | 'known'

export function costKind(r: Pick<MonthUsageRow, 'cost_usd_cents' | 'input_tokens' | 'output_tokens'>): CostKind {
  const c = r.cost_usd_cents
  if (c === null || c === undefined || !Number.isFinite(Number(c))) return 'unknown'
  if (Number(c) === 0 && (Number(r.input_tokens) || 0) + (Number(r.output_tokens) || 0) > 0) return 'sub_cent'
  return 'known'
}

export function summariseMonthUsage(
  rows: MonthUsageRow[],
  now: Date,
  labelFor: (agentKey: string | null) => string,
): MonthUsageView {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const daily = new Map<string, MonthUsageDay>()
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 864e5).toISOString().slice(0, 10)
    daily.set(d, { date: d.slice(5), cents: 0, unknown_calls: 0, sub_cent_calls: 0 })
  }
  const features = new Map<string, MonthUsageFeature>()
  let unknownMonth = 0, subCentMonth = 0, unknown30 = 0

  for (const r of rows ?? []) {
    const kind = costKind(r)
    const cents = kind === 'unknown' ? 0 : Number(r.cost_usd_cents)
    const day = daily.get(String(r.created_at).slice(0, 10))
    if (day) {
      if (kind === 'unknown') { day.unknown_calls += 1; unknown30 += 1 }
      else day.cents += cents
      if (kind === 'sub_cent') day.sub_cent_calls += 1
    }
    if (new Date(r.created_at) >= monthStart) {
      const label = labelFor(r.agent_key)
      const f = features.get(label) ?? { feature: label, cents: 0, unknown_calls: 0, sub_cent_calls: 0 }
      if (kind === 'unknown') { f.unknown_calls += 1; unknownMonth += 1 }
      else f.cents += cents
      if (kind === 'sub_cent') { f.sub_cent_calls += 1; subCentMonth += 1 }
      features.set(label, f)
    }
  }

  return {
    currency: 'USD',
    daily: [...daily.values()],
    by_feature: [...features.values()].sort((a, b) => b.cents - a.cents || (b.unknown_calls + b.sub_cent_calls) - (a.unknown_calls + a.sub_cent_calls)),
    unknown_cost_calls_this_month: unknownMonth,
    sub_cent_calls_this_month: subCentMonth,
    unknown_cost_calls_30d: unknown30,
  }
}

/** Under a US-cent figure: what it leaves out. Null when nothing is left out. */
export function usageCaveat(unknownCalls: number, subCentCalls: number): string | null {
  const notes: string[] = []
  if (unknownCalls > 0) notes.push(`+ ${unknownCalls} call${unknownCalls === 1 ? '' : 's'} with unknown cost`)
  if (subCentCalls > 0) notes.push(`${subCentCalls} call${subCentCalls === 1 ? '' : 's'} under 1¢ each, recorded as 0¢`)
  return notes.length ? notes.join(' · ') : null
}
