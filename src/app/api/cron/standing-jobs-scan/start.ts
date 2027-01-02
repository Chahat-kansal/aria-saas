import { supabaseAdmin } from '@/lib/supabase-admin'
import { noted } from '@/lib/db/saved'
import { recordEvent } from '@/lib/moat/recordEvent'
import { runPreparedDraft } from '@/app/api/cron/standing-jobs-scan/prepared-draft'
import { runRoleSkill } from '@/app/api/cron/standing-jobs-scan/role-skill'

export interface StandingJob { id: string; business_id: string; title: string | null; task_prompt: string | null; spec: unknown }

/** One standing job, started now: on its hour (the scan) or because something happened (V13, ../wake). Moved out of the scan, unchanged, so both start it the same way. */
export async function startStanding(job: StandingJob, now: Date): Promise<void> {
  const nowIso = now.toISOString()
  // Reset to queued + bump last_run_at up front, so a scan re-run this same hour (Vercel
  // retries, dispatcher re-invocation) never double-fires the same job twice in one day.
  noted(await supabaseAdmin.from('aria_user_tasks').update({
    status: 'queued', last_run_at: nowIso, updated_at: nowIso,
    steps: [{ label: 'Queued', state: 'pending' }], progress_step: 0,
  }).eq('id', job.id), 'standing job marked as started')
  await recordEvent({ business_id: job.business_id as string, entity_type: 'job', entity_id: job.id as string, event_type: 'job_created', actor: 'cron' })

  // PARITY-12 P2 — a PREPARED-NOT-SENT draft ("every Monday draft the supplier order") runs the real
  // generator here, in the cron (WALL 8: only a cron may hand an agent the service-role client). The
  // drafts land in Decisions / purchase_order_drafts as pending; nothing is sent.
  const spec = (job.spec ?? {}) as { kind?: string; draft?: string; skill?: string }
  // OTHER-AI-45 P4 — a NAMED ROLE ("The Closer") runs its built-in job skill here; drafts/proposals only.
  if (spec.kind === 'role_skill') {
    await runRoleSkill({ id: job.id as string, business_id: job.business_id as string, title: job.title as string, spec })
    return
  }
  if (spec.kind === 'prepared_draft') {
    await runPreparedDraft({ id: job.id as string, business_id: job.business_id as string, title: job.title as string, task_prompt: job.task_prompt as string, draft: spec.draft ?? 'other', spec })
    return
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? ''
  const cronSec = process.env.CRON_SECRET ?? ''
  // Awaited (not waitUntil) — this IS the cron invocation itself, already within its own
  // maxDuration budget; no separate client connection to decouple from.
  await fetch(appUrl + '/api/aria/process-user-task', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cron-secret': cronSec },
    body: JSON.stringify({ task_id: job.id, business_id: job.business_id }),
  }).catch(() => {})
}
