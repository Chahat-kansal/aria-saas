import { findJobSkill } from '@/lib/aria/skills/registry'
import { runJobSkill } from '@/lib/aria/ask/strategies/skill'
import { planJob } from '@/lib/aria/jobs/run-job'
import type { JobSkill } from '@/lib/aria/skills/types'
import { inJobScope } from './job-scope'

/** M46 — which built-in jobs an agent runs, or what else it would do. Used for the practice run and for "what it may use". */
export type AgentWork = { skills: JobSkill[] } | { does: 'writes_up' | 'document' | 'file' | 'dashboard' | 'draft' }
export function workOf(a: { task_prompt: string; spec: Record<string, unknown> | null }): AgentWork {
  const spec = a.spec ?? {}
  if (spec.kind === 'role_skill') { const s = findJobSkill(String(spec.skill ?? '')); return s ? { skills: [s] } : { does: 'writes_up' } }
  if (spec.kind === 'prepared_draft') return spec.draft === 'supplier_order' ? { skills: [findJobSkill('order')!] } : { does: 'draft' }
  const plan = planJob(a.task_prompt)
  if (plan.maker === 'skills') return { skills: plan.slugs.map(s => findJobSkill(s)!) }
  return { does: plan.maker === 'document' ? 'document' : plan.maker === 'workshop' ? 'file' : plan.maker === 'view' ? 'dashboard' : 'writes_up' }
}

const WOULD: Record<Exclude<AgentWork, { skills: unknown }>['does'], string> = {
  writes_up: 'It would read your records and write up the answer as a document for you.',
  document: 'It would read your records and make a document for you.',
  file: 'It would make a file for you.',
  dashboard: 'It would read your sales and make a sales view for you.',
  draft: 'It would prepare a draft for you to look at.',
}

export interface PracticeResult { text: string; real: boolean; kept_back: number }
/**
 * What this agent would do right now. A built-in job really reads the shop's records and shows its real result; every write under it is
 * refused (job-scope.ts). Anything that needs paid AI is described instead, so a practice run is always free.
 */
export async function practiceRun(businessId: string, a: { task_prompt: string; spec: Record<string, unknown> | null }): Promise<PracticeResult> {
  const work = workOf(a)
  if (!('skills' in work)) return { real: false, kept_back: 0, text: WOULD[work.does] + ' This needs Aria’s paid AI, so a practice run does not make it. Nothing would be sent, ordered or changed.' }
  return inJobScope({ practice: true }, async s => {
    const parts: string[] = []
    for (const k of work.skills) parts.push((await runJobSkill(k, businessId, '/' + k.slash)).text)
    return { real: true, text: parts.join('\n\n'), kept_back: s.held.filter(t => t !== 'reorder_settings').length }
  })
}
