import { supabaseAdmin } from '@/lib/supabase-admin'
import { recordEvent } from '@/lib/moat/recordEvent'
import { describeSchedule } from '@/lib/aria/proactive/schedule'
import { changeAgent, type AgentRow } from './versions'
import { eventOf } from './events'
import type { RoleTemplate } from './roles'

/** A named role from chat, or one picked from the gallery (M45). */
export type Hireable = Pick<RoleTemplate, 'name' | 'skill' | 'duty'> & { id: string }

/**
 * OTHER-AI-45 P4 — save a named role as ONE standing job (aria_user_tasks — the Jobs tab's STANDING list
 * already shows, pauses and edits these). WALL 6: the owner is told "hired" only when the row saved.
 * One role of each kind per venue: asking again moves the existing role's hour instead of adding a twin.
 */
export async function hireRole(businessId: string, role: Hireable, schedule: string, said: string): Promise<{ ok: boolean; reply: string; when: string }> {
  const when = describeSchedule(schedule) + (eventOf(schedule) ? '' : ' (your venue\u2019s time)')
  const { data: existing, error: exErr } = await supabaseAdmin.from('aria_user_tasks').select('id, title, task_prompt, schedule, enabled, created_at, spec')
    .eq('business_id', businessId).contains('spec', { kind: 'role_skill', role: role.id }).limit(1)
  if (exErr) { console.error('[roles] existing read failed:', exErr.message); return { ok: false, when, reply: "I couldn't check your team just now — nobody was hired. Try again in a minute." } }
  const prior = (existing ?? [])[0] as (AgentRow & { id: string; enabled: boolean }) | undefined
  if (prior) {
    const { error } = await supabaseAdmin.from('aria_user_tasks').update({ schedule, ...(changeAgent(prior, { schedule }, 'owner', 'New time, asked for in chat', new Date()) ?? {}), enabled: true, updated_at: new Date().toISOString() }).eq('id', prior.id).eq('business_id', businessId)
    if (error) { console.error('[roles] update failed:', error.message); return { ok: false, when, reply: `I couldn't update ${role.name} just now — nothing changed. Try again in a minute.` } }
    return { ok: true, when, reply: `${role.name} is already on your team — now working ${when.toLowerCase()}. Pause or change it in [Jobs → Standing](/owner?to=jobs).` }
  }
  const { data: row, error } = await supabaseAdmin.from('aria_user_tasks').insert({
    business_id: businessId, title: role.name, task_prompt: '/' + role.skill, status: 'done', schedule, enabled: true,
    created_by: 'owner', notify_email: true,
    spec: { kind: 'role_skill', role: role.id, skill: role.skill, said: said.slice(0, 300) },
    steps: [{ label: 'Hired ' + role.name + ' — ' + when, state: 'done' }],
  }).select('id').maybeSingle()
  if (error || !row) { console.error('[roles] insert failed:', error?.message ?? 'no row'); return { ok: false, when, reply: `I couldn't hire ${role.name} just now — nothing was saved. Try again in a minute.` } }
  await recordEvent({ business_id: businessId, entity_type: 'job', entity_id: row.id as string, event_type: 'job_created', actor: 'owner' })
  return {
    ok: true, when,
    reply: `Hired **${role.name}**. ${when}, it ${role.duty}. You'll get the result in Jobs and a heads-up on your chosen channels. `
      + 'It never sends, spends or publishes anything — anything that needs doing comes to you as a proposal. Pause, change the time or let it go in [Jobs → Standing](/owner?to=jobs).',
  }
}
