import { supabaseAdmin } from '@/lib/supabase-admin'
import { getRevenueForRange } from '@/lib/aria/revenue-snapshot'
import { addDaysYmd, todayAEST, toAESTStart, toAESTEnd } from '@/lib/date-au'
import { METRIC_LABEL } from './goals-shared'

/**
 * OTHER-AI-45 P5 — THE GOAL IS A POS NUMBER (Meta Muse's "give it a goal", flipped: Muse plans toward a goal
 * it can never measure; Aria's goal is a ledger number, and progress is read from the ledger).
 *
 * Measured from the business's own rows, in the goal's period on the venue's calendar:
 *   revenue        completed sales (getRevenueForRange — the canonical helper, status 'completed')
 *   avg_ticket     the same revenue ÷ the same transaction count
 *   new_customers  pos_customers created in the period (not deleted, not merged away)
 * Honestly UNKNOWN (never estimated — GROUNDING-TEETH):
 *   gross_profit_pct, waste_cost  product costs are not real yet (most are price × 0.4)
 *   labour_pct                    no canonical labour-cost-for-a-period helper is chosen yet
 *   covers                        sales are not covers; nothing records covers
 *   custom                        the owner's own measure — Aria can't read it
 */
export interface GoalLike {
  id: string; title: string; target_metric: string | null; target_value: number | null; target_unit: string | null
  baseline_value: number | null; period_start: string | null; period_end: string | null; created_at?: string | null
}
export interface GoalProgress {
  metric: string | null
  value: number | null
  unit: 'aud' | 'count' | 'pct' | null
  from: string | null
  to: string | null
  /** value ÷ target, 0–1+, when both are known and the metric is an "up" metric. */
  share_of_target: number | null
  /** What is left to reach the target (aud/count), when known. */
  gap: number | null
  days_left: number | null
  unknown_reason: string | null
}

export const UNKNOWN: Record<string, string> = {
  gross_profit_pct: 'gross profit needs real product costs, and most costs in Aria are still placeholders',
  waste_cost: 'waste cost needs real product costs, and most costs in Aria are still placeholders',
  labour_pct: 'labour % needs a labour-cost-for-a-period figure Aria doesn\u2019t compute yet',
  covers: 'nothing in the POS records covers (a sale is not a cover)',
  custom: 'this is your own measure — Aria can\u2019t read it from your records',
}

/** Pure: the window a goal is measured over, on the venue calendar. */
export function goalWindow(g: GoalLike, today: string): { from: string | null; to: string; days_left: number | null } {
  const from = g.period_start ?? (g.created_at ? g.created_at.slice(0, 10) : null)
  const end = g.period_end && g.period_end < today ? g.period_end : today
  const daysLeft = g.period_end ? Math.max(0, Math.round((Date.parse(g.period_end + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86_400_000)) : null
  return { from, to: end, days_left: daysLeft }
}

/** Pure: shape a measured value against the goal's target. */
export function shapeProgress(g: GoalLike, value: number | null, unit: GoalProgress['unit'], w: { from: string | null; to: string; days_left: number | null }, unknown: string | null): GoalProgress {
  const target = g.target_value == null ? null : Number(g.target_value)
  const share = value != null && target ? value / target : null
  const gap = value != null && target != null && (unit === 'aud' || unit === 'count') ? Math.max(0, target - value) : null
  return { metric: g.target_metric, value, unit, from: w.from, to: w.to, share_of_target: share, gap, days_left: w.days_left, unknown_reason: unknown }
}

export async function goalProgress(businessId: string, g: GoalLike, tz: string | null): Promise<GoalProgress> {
  const today = todayAEST(tz)
  const w = goalWindow(g, today)
  const metric = g.target_metric
  if (!metric) return shapeProgress(g, null, null, w, 'this goal has no number to measure')
  if (UNKNOWN[metric]) return shapeProgress(g, null, null, w, UNKNOWN[metric])
  if (!w.from) return shapeProgress(g, null, null, w, 'this goal has no start date')
  if (w.from > w.to) return shapeProgress(g, null, null, w, 'this goal\u2019s period hasn\u2019t started')
  if (metric === 'revenue' || metric === 'avg_ticket') {
    const r = await getRevenueForRange(businessId, w.from, w.to, tz)
    if (metric === 'revenue') return shapeProgress(g, Math.round(r.revenue * 100) / 100, 'aud', w, null)
    return r.transaction_count ? shapeProgress(g, Math.round((r.revenue / r.transaction_count) * 100) / 100, 'aud', w, null) : shapeProgress(g, null, 'aud', w, 'no completed sales in the period yet')
  }
  if (metric === 'food_cost_pct') {
    const { readFoodCost } = await import('./food-cost')
    // Every line sold is read, so at most the last four weeks of the period.
    const four = addDaysYmd(w.to, -27), from = w.from < four ? four : w.from, [r] = await readFoodCost(businessId, [[from, w.to]], tz)
    return { ...shapeProgress(g, r.pct, 'pct', { ...w, from }, r.why), share_of_target: null, gap: null } // less is better: a bar filling up would say the opposite
  }
  if (metric === 'new_customers') {
    const { count, error } = await supabaseAdmin.from('pos_customers').select('id', { count: 'exact', head: true })
      .eq('business_id', businessId).is('deleted_at', null).is('merged_into', null)
      .gte('created_at', toAESTStart(w.from, tz)).lte('created_at', toAESTEnd(w.to, tz))
    if (error) throw new Error('pos_customers count failed: ' + error.message)
    return shapeProgress(g, count ?? 0, 'count', w, null)
  }
  return shapeProgress(g, null, null, w, 'Aria can\u2019t measure ' + (METRIC_LABEL[metric as keyof typeof METRIC_LABEL] ?? metric) + ' yet')
}

/** One line for the owner and for the prompt. Pure. */
export function progressLine(p: GoalProgress, targetValue: number | null): string {
  if (p.value == null) return 'Progress: unknown — ' + (p.unknown_reason ?? 'not measurable') + '.'
  const fmt = (v: number) => p.unit === 'aud' ? '$' + v.toFixed(2) : p.unit === 'pct' ? v + '%' : String(v)
  return 'Progress (measured from your records, ' + p.from + ' to ' + p.to + '): ' + fmt(p.value)
    + (targetValue != null ? ' of ' + fmt(Number(targetValue)) + (p.share_of_target != null ? ' (' + Math.round(p.share_of_target * 100) + '%)' : '') : '')
    + (p.gap != null && p.gap > 0 ? ' — ' + fmt(p.gap) + ' to go' : p.gap === 0 ? ' — target reached' : '')
    + (p.days_left != null ? ', ' + p.days_left + ' day' + (p.days_left === 1 ? '' : 's') + ' left' : '') + '.'
}
