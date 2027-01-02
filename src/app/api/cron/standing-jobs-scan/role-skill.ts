import { supabaseAdmin } from '@/lib/supabase-admin'
import { LIMIT_NOTE, recordRun, runWithinLimit } from '@/lib/aria/agents/spend'
import { findJobSkill } from '@/lib/aria/skills/registry'
import { runJobSkill } from '@/lib/aria/ask/strategies/skill'
import { runKey } from '@/lib/aria/proactive/run-key'

/**
 * OTHER-AI-45 P4 — a NAMED ROLE's run ("The Closer", "The Buyer" …): the role's built-in job skill runs here,
 * in the cron (WALL 8: only a cron hands an agent the service-role client), exactly as the `/close` (etc.)
 * slash runs it in Ask — same runner, $0, drafts/proposals only. The result is kept as a document in
 * "Made for you" and the owner hears about it on their own channels (deliverToOwner: opt-in, quiet hours).
 */
const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string))

export function roleOutputHtml(title: string, text: string): string {
  const body = esc(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')
  return '<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5"><h2 style="font-size:18px">' + esc(title) + '</h2>' + body + '</div>'
}

/** The first thing the result says, for the run history. */
export const plainFirstLine = (t: string): string => t.replace(/\*\*/g, '').split('\n').map(l => l.trim()).find(l => l && !l.startsWith('|')) ?? ''

export async function runRoleSkill(job: { id: string; business_id: string; title: string; spec: { skill?: string } & Record<string, unknown> }): Promise<void> {
  const started = new Date().toISOString()
  const skill = findJobSkill(job.spec.skill ?? null)
  const fail = async (msg: string, cost: number | null = 0) => {
    const at = new Date().toISOString()
    const { error } = await supabaseAdmin.from('aria_user_tasks').update({ status: 'failed', error_message: msg.slice(0, 500), completed_at: at, updated_at: at }).eq('id', job.id)
    if (error) console.error('[role-skill] failure could not be recorded:', error.message)
    await recordRun(job, false, { cost_cents: cost, note: msg, stopped_by_limit: msg === LIMIT_NOTE })
  }
  if (!skill) return fail('This role\u2019s job skill (' + String(job.spec.skill) + ') no longer exists.')
  const { error: runErr } = await supabaseAdmin.from('aria_user_tasks').update({
    status: 'running', started_at: started, updated_at: started, steps: [{ label: skill.name, state: 'active' }], progress_step: 0,
  }).eq('id', job.id)
  if (runErr) console.error('[role-skill] running update failed:', runErr.message)
  try {
    const ran = await runWithinLimit(job, () => runJobSkill(skill, job.business_id, '/' + skill.slash))
    if ('held' in ran) return await fail(ran.held)
    if ('error' in ran) return await fail(ran.error.message, ran.cost_cents)
    const out = ran.value
    const day = started.slice(0, 10)
    const { data: saved, error: oErr } = await supabaseAdmin.from('aria_task_outputs').insert({
      business_id: job.business_id, title: job.title + ' — ' + day, task_prompt: '/' + skill.slash, output_kind: 'document',
      render_html: roleOutputHtml(job.title + ' — ' + skill.name, out.text),
      data_snapshot: { text: out.text, figures: out.figures, unknown: out.unknown, proposal: out.proposal ?? null, role_job_id: job.id },
      status: 'ready',
    }).select('id').maybeSingle()
    if (oErr) console.error('[role-skill] output save failed (result still in the job step):', oErr.message)
    const done = new Date().toISOString()
    const { error: doneErr } = await supabaseAdmin.from('aria_user_tasks').update({
      status: 'done', error_message: null, completed_at: done, updated_at: done, last_run_at: done, progress_step: 1,
      ...(saved?.id ? { output_id: saved.id } : {}),
      steps: [{ label: skill.name + ' — done', state: 'done' }],
    }).eq('id', job.id)
    if (doneErr) console.error('[role-skill] done update failed:', doneErr.message)
    await recordRun(job, true, { cost_cents: ran.cost_cents, output_id: (saved?.id as string) ?? null, note: plainFirstLine(out.text) })
    const { deliverToOwner } = await import('@/lib/aria/proactive/channels')
    const { data: b, error: bErr } = await supabaseAdmin.from('businesses').select('slug').eq('id', job.business_id).maybeSingle()
    if (bErr) console.error('[role-skill] slug read failed:', bErr.message)
    await deliverToOwner({
      businessId: job.business_id, kind: 'job', subjectKey: runKey('role', job.id, job.spec.event_state ? started : day), subjectType: 'job', reason: 'job_done',
      title: job.title + ': ' + skill.name, body: out.text, short: ('Aria · ' + job.title + ': ' + out.text.replace(/\*\*/g, '')).slice(0, 290),
      url: '/owner/' + ((b?.slug as string) ?? '') + '/jobs',
    })
  } catch (e) {
    await fail((e as Error).message)
  }
}
