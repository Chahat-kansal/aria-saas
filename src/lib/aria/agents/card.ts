import { describeSchedule } from '@/lib/aria/proactive/schedule'
import { knowsOf } from './knows'
import { capOf, versionsOf, type AgentRow } from './versions'
import { workOf } from './practice'

/** M46 — one agent as the owner's screen shows it. Pure. */
export function agentCard(a: AgentRow & { id: string; enabled: boolean; status: string; last_run_at: string | null }) {
  const versions = versionsOf(a), work = workOf(a)
  return {
    id: a.id, title: a.title, when: describeSchedule(a.schedule), schedule: a.schedule, enabled: a.enabled !== false, last_run_at: a.last_run_at,
    /** True when it only runs Aria's own code and never pays for AI. */
    free: 'skills' in work && work.skills.every(s => s.costTier === 'free' || s.id === 'bas') && a.spec?.kind !== 'prepared_draft',
    knows: knowsOf(a),
    cap_cents: capOf(a.spec), version: versions[versions.length - 1].v,
  }
}
export type AgentCard = ReturnType<typeof agentCard>
