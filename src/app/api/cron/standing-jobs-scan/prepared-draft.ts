import { supabaseAdmin } from '@/lib/supabase-admin'
import { runAgent } from '@/lib/agents/orchestrator'
import { LIMIT_NOTE, recordRun, runWithinLimit } from '@/lib/aria/agents/spend'
import { notifyOwner } from '@/lib/push/notifyOwner'
import { runKey } from '@/lib/aria/proactive/run-key'

/**
 * PARITY-12 P2 — PREPARED, NEVER SENT. A standing job like "every Monday 7am draft the supplier order".
 *
 * LIVES UNDER src/app/api/cron/ ON PURPOSE (WALL 8, service-role-rule.ts): handing an agent the
 * service-role client is a cron's privilege. Its only caller is standing-jobs-scan.
 *
 *   supplier_order → the REAL reorder agent (lib/agents/reorder-agent.ts) — it writes purchase_order_drafts
 *                    with status 'pending_approval' and agent decisions. Nothing is emailed to a supplier.
 *   anything else  → the existing deliverable runner (process-user-task) writes the draft as a document in
 *                    Jobs. Routing rosters / review replies to their own generators is BRAIN-9 (K3), not here.
 */
export async function runPreparedDraft(job: { id: string; business_id: string; title: string; task_prompt: string; draft: string; spec?: Record<string, unknown> }): Promise<void> {
  if (job.draft !== 'supplier_order') {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? ''
    await fetch(appUrl + '/api/aria/process-user-task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-cron-secret': process.env.CRON_SECRET ?? '' },
      body: JSON.stringify({ task_id: job.id, business_id: job.business_id }),
    }).catch(e => console.error('[prepared-draft] dispatch failed:', (e as Error).message))
    return
  }

  const started = new Date()
  const { error: runErr } = await supabaseAdmin.from('aria_user_tasks').update({
    status: 'running', started_at: started.toISOString(), updated_at: started.toISOString(),
    steps: [{ label: 'Checking stock against sales', state: 'active' }, { label: 'Drafting orders (not sent)', state: 'pending' }], progress_step: 0,
  }).eq('id', job.id)
  if (runErr) console.error('[prepared-draft] running update failed:', runErr.message)

  const agent = { id: job.id, business_id: job.business_id, spec: job.spec ?? null }
  let cost: number | null = 0
  try {
    const ran = await runWithinLimit(agent, () => runAgent('reorder', job.business_id, supabaseAdmin))
    if ('held' in ran) throw new Error(ran.held)
    cost = ran.cost_cents
    if ('error' in ran) throw ran.error
    const result = ran.value
    const { count, error: cErr } = await supabaseAdmin.from('purchase_order_drafts').select('id', { count: 'exact', head: true })
      .eq('business_id', job.business_id).eq('status', 'pending_approval').gte('created_at', started.toISOString())
    if (cErr) console.error('[prepared-draft] draft count failed:', cErr.message)
    const drafts = count ?? null
    const done = new Date().toISOString()
    // BROKEN-WRITES-1 (B2) — "Nothing needs reordering" is only true when the run had no errors. A draft the
    // database refused used to be reported as nothing to order.
    const failed = result.errors.length > 0 && (drafts === 0 || !result.decisions.length)
    const note = failed ? 'The order could not be drafted.' : drafts === null ? 'Drafts prepared — open Decisions to review.' : drafts === 0 ? 'Nothing needs reordering this week.' : drafts + ' draft order' + (drafts === 1 ? '' : 's') + ' ready to review. Nothing was sent.'
    const { error: doneErr } = await supabaseAdmin.from('aria_user_tasks').update({
      status: failed ? 'failed' : 'done',
      error_message: result.errors.length ? result.errors.map(e => e.message).join('; ').slice(0, 500) : null,
      completed_at: done, updated_at: done, last_run_at: done, progress_step: 2,
      steps: [{ label: 'Checking stock against sales', state: 'done' }, { label: note, state: 'done' }],
    }).eq('id', job.id)
    if (doneErr) console.error('[prepared-draft] done update failed:', doneErr.message)
    await recordRun(agent, !failed, { cost_cents: cost, note })
    if (!failed && drafts !== 0) {
      const { data: b, error: bErr } = await supabaseAdmin.from('businesses').select('slug').eq('id', job.business_id).maybeSingle()
      if (bErr) console.error('[prepared-draft] business slug read failed:', bErr.message)
      void notifyOwner({
        business_id: job.business_id, subject_type: 'job', subject_id: runKey(job.id, done.slice(0, 10)), reason: 'job_done',
        title: 'Supplier order drafted', body: note, url: '/owner/' + ((b?.slug as string) ?? '') + '/decisions',
      }).catch(() => {})
    }
  } catch (e) {
    const msg = (e as Error).message
    const at = new Date().toISOString()
    const { error: fErr } = await supabaseAdmin.from('aria_user_tasks').update({ status: 'failed', error_message: msg.slice(0, 500), completed_at: at, updated_at: at }).eq('id', job.id)
    if (fErr) console.error('[prepared-draft] failure could not be recorded:', fErr.message)
    await recordRun(agent, false, { cost_cents: cost, note: msg, stopped_by_limit: msg === LIMIT_NOTE })
  }
}
