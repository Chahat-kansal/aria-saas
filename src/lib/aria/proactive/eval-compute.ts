import { evaluateGate, compileRule, type StandingRule, type ApprovalGrant } from './policy'
import { parseScheduleRequest, isScheduleDueNow, inQuietHours } from './schedule'
import { senderMatches, type InboundChannel } from './identity'

/**
 * PARITY-12 — the pure checks behind the proactive Ask eval tasks (tasks-proactive.ts), run by the eval's
 * `compute` dependency (subject 'proactive'). Each `check` exercises the REAL function the product uses.
 */
export function proactiveEval(i: Record<string, unknown>): Record<string, unknown> {
  switch (i.check) {
    case 'schedule': {
      const p = parseScheduleRequest(String(i.message))
      const at = i.at ? new Date(String(i.at)) : null
      return {
        schedule: p?.schedule ?? null, kind: p?.kind ?? null, label: p?.label ?? null,
        due_at: p && at ? isScheduleDueNow({ schedule: p.schedule, enabled: true, last_run_at: null }, String(i.tz), at) : null,
        due_before: p && i.before ? isScheduleDueNow({ schedule: p.schedule, enabled: true, last_run_at: null }, String(i.tz), new Date(String(i.before))) : null,
      }
    }
    case 'rule_gate': {
      const c = compileRule(String(i.rule))
      const rules: StandingRule[] = c ? [{
        id: 'r', effect: c.effect, domains: c.domains, action_kinds: c.action_kinds, max_amount_cents: c.max_amount_cents, scope: c.scope,
        status: String(i.status ?? 'active'), confirmed_by: i.confirmed === false ? null : 'owner', valid_from: '2026-01-01T00:00:00Z', expires_at: null,
      }] : []
      const grants = (i.grants ?? []) as ApprovalGrant[]
      const d = evaluateGate(
        { domain: String(i.domain), kinds: [String(i.kind)], amount_cents: i.amount_cents === null ? null : Number(i.amount_cents) },
        rules, grants, { now: new Date(String(i.now ?? '2026-12-21T02:00:00Z')), venueWeekday: Number(i.weekday ?? 1), usedCents: {}, usedCount: {} },
      )
      return { compiled: c ? c.effect : null, decision: d.decision }
    }
    case 'quiet': return { quiet: inQuietHours({ start: Number(i.start), end: Number(i.end) }, String(i.tz), new Date(String(i.at))) }
    case 'sender': {
      const linked = (i.linked ?? {}) as { phone?: string; verified?: boolean }
      const phone = { on: true, phone: linked.phone ?? null, verified_at: linked.verified ? '2026-12-20T00:00:00Z' : null }
      const off = { on: false, phone: null, verified_at: null }
      const ch = String(i.channel) as InboundChannel
      return { answered: senderMatches(ch, String(i.from), { sms: ch === 'sms' ? phone : off, whatsapp: ch === 'whatsapp' ? phone : off }, (i.owner_email as string | null) ?? null, i.authenticated === true) }
    }
    default: return { error: 'unknown check ' + String(i.check) }
  }
}
