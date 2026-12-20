import { summariseMoneyFound, findRegulars } from '@/lib/aria/skills/runners-ledger'
import { parseWatchRequest, belowPar } from '@/lib/aria/watchers/parse'
import { withPageRecord } from '@/lib/aria/ask/page-context'
import { parseRoleRequest } from '@/lib/aria/agents/roles'
import { goalWindow, shapeProgress, progressLine } from '@/lib/aria/goals/progress'
import { buildGoalCampaignDraft } from '@/lib/aria/goals/campaign-draft'
import { pickShiftOpener } from '@/lib/aria/opener/shift-opener'

/**
 * OTHER-AI-45 — the pure checks behind tasks-otherai.ts (subject 'otherai'). Each `check` runs the REAL
 * function the product uses; nothing here re-implements it.
 */
export function otherAiEval(i: Record<string, unknown>): Record<string, unknown> {
  switch (i.check) {
    case 'money_found': {
      const m = summariseMoneyFound((i.outcomes ?? []) as never, Number(i.awaiting ?? 0), (i.edits ?? []) as never, String(i.since), String(i.tz ?? 'Australia/Melbourne'))
      return { saved: m.saved_attributable, checked: m.checked.length, roster_change: m.roster.change, roster_unknown: m.roster.unknown }
    }
    case 'regulars': {
      const r = findRegulars((i.sales ?? []) as never, (i.items ?? []) as never, new Map(Object.entries((i.names ?? {}) as Record<string, string>)), Number(i.weekday), String(i.today), String(i.tz ?? 'Australia/Melbourne'))
      return { names: r.map(x => x.name).join(','), first_usual: r[0]?.usual ?? null }
    }
    case 'watch': {
      const w = parseWatchRequest(String(i.message))
      return { kind: w?.kind ?? null, term: w && w.kind === 'stock_below' ? w.term : null, threshold: w?.threshold ?? null }
    }
    case 'below_par': return { below: belowPar({ stock_quantity: i.stock as number | null, reorder_point: i.reorder_point as number | null, low_stock_threshold: i.low_stock_threshold as number | null }) }
    case 'page_record': return { mentions: withPageRecord([], { route: i.route }).map(m => m.type + ':' + m.id).join(',') }
    case 'role': { const r = parseRoleRequest(String(i.message)); return { role: r?.role.id ?? null, skill: r?.role.skill ?? null, schedule: r?.schedule ?? null } }
    case 'goal': {
      const g = { id: 'g', title: 'Goal', target_metric: String(i.metric), target_value: Number(i.target), target_unit: 'aud', baseline_value: null, period_start: String(i.start), period_end: String(i.end) }
      const p = shapeProgress(g, i.value == null ? null : Number(i.value), i.value == null ? null : 'aud', goalWindow(g, String(i.today)), i.value == null ? 'not measurable' : null)
      const line = progressLine(p, g.target_value)
      return { share: p.share_of_target, gap: p.gap, days_left: p.days_left, line_unknown: /^Progress: unknown/.test(line), drafted: !('refused' in buildGoalCampaignDraft(g, p, line, 'Sip', 10)) }
    }
    case 'opener': { const o = pickShiftOpener(Number(i.minutes), { low_stock: i.low_stock as number | null, decisions: i.decisions as number | null, takings_today: (i.takings ?? null) as number | null, sales_today: null }, '/d'); return { action: o?.action.value ?? null } }
    default: return { error: 'unknown check ' + String(i.check) }
  }
}
