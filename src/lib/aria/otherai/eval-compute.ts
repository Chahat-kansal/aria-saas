import { summariseMoneyFound, findRegulars } from '@/lib/aria/skills/runners-ledger'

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
    default: return { error: 'unknown check ' + String(i.check) }
  }
}
