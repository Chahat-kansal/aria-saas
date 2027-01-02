export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { runJob, plainJobError, JobCancelled } from '@/lib/aria/jobs/run-job'
import { recordEvent } from '@/lib/moat/recordEvent'
import { notifyOwner } from '@/lib/push/notifyOwner'
import { runKey } from '@/lib/aria/proactive/run-key'
import { LIMIT_NOTE, recordRun, runWithinLimit } from '@/lib/aria/agents/spend'

export async function POST(req: NextRequest): Promise<NextResponse> {
  // Fail closed: if CRON_SECRET is unset the route is always blocked (same pattern as verifyCronAuth).
  const cronSecret = process.env.CRON_SECRET
  const headerSecret = req.headers.get('x-cron-secret') ?? ''
  if (!cronSecret || headerSecret !== cronSecret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: { task_id?: string; business_id?: string }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }) }

  const { task_id, business_id } = body
  if (!task_id) return NextResponse.json({ error: 'task_id required' }, { status: 400 })

  const { data: task } = await supabaseAdmin
    .from('aria_user_tasks')
    .select('*')
    .eq('id', task_id)
    .maybeSingle()

  if (!task) return NextResponse.json({ error: 'Task not found' }, { status: 404 })
  if (task.status !== 'queued') return NextResponse.json({ ok: true, status: task.status })

  const bid = business_id ?? task.business_id

  // PARITY-RESEARCH P3 — a research task runs the research engine (plan → searches → pages → cited
  // report) on this same durable runner, instead of generateDeliverable. Every other task is unchanged.
  // The task's business is the ROW's business — a body business_id that disagrees is refused.
  const spec = (task.spec ?? {}) as { kind?: string; goal_id?: string }
  if (spec.kind === 'research') {
    if (bid !== task.business_id) return NextResponse.json({ error: 'business mismatch' }, { status: 400 })
    const { runResearchTask } = await import('@/lib/aria/research/engine')
    const { liveResearchDeps } = await import('@/lib/aria/research/store')
    try {
      const outcome = await runResearchTask(
        { id: task.id as string, business_id: task.business_id as string, status: task.status as string, title: task.title as string, task_prompt: task.task_prompt as string, spec: spec as never },
        await liveResearchDeps(),
      )
      await recordEvent({ business_id: bid, entity_type: 'job', entity_id: task_id, event_type: outcome.status === 'failed' ? 'job_failed' : 'job_completed', actor: 'cron' })
      if (outcome.status !== 'cancelled') {
        const { data: b, error: slugErr } = await supabaseAdmin.from('businesses').select('slug').eq('id', bid).maybeSingle()
        if (slugErr) console.error('[process-user-task] research: slug read failed (push link falls back to /owner//jobs):', slugErr.message)
        void notifyOwner({
          business_id: bid, subject_type: 'job', subject_id: task_id, reason: outcome.status === 'done' ? 'job_done' : 'job_failed',
          title: outcome.status === 'done' ? 'Research ready: ' + (task.title as string) : 'Research didn\'t finish',
          body: outcome.status === 'done' ? 'Your research report is ready to open.' : (outcome.note ?? 'Tap to see what went wrong.'),
          url: '/owner/' + ((b?.slug as string) ?? '') + '/jobs',
        }).catch(() => {})
      }
      return NextResponse.json({ ok: outcome.status !== 'failed', ...outcome })
    } catch (err) {
      const msg = (err as Error).message
      const failedAt = new Date().toISOString()
      const { error: upErr } = await supabaseAdmin.from('aria_user_tasks').update({ status: 'failed', error_message: msg.slice(0, 500), completed_at: failedAt, updated_at: failedAt })
        .eq('id', task_id).neq('status', 'cancelled')
      if (upErr) console.error('[process-user-task] research failure could not be recorded:', upErr.message)
      await recordEvent({ business_id: bid, entity_type: 'job', entity_id: task_id, event_type: 'job_failed', actor: 'cron' })
      return NextResponse.json({ ok: false, error: msg }, { status: 500 })
    }
  }

  const startedAt = new Date().toISOString()
  // GAPS-1 (K3) — the job goes to the maker that can do it (lib/aria/jobs/run-job.ts), which writes each real
  // step as it starts. This first one stands only until then.
  await supabaseAdmin.from('aria_user_tasks').update({
    status: 'running', started_at: startedAt, updated_at: startedAt,
    steps: [{ label: 'Starting', state: 'active' }], progress_step: 0,
  }).eq('id', task_id)

  const agent = { id: task_id, business_id: task.business_id as string, spec: spec as Record<string, unknown> }
  let cost: number | null = 0
  try {
    // PH-4 additively selects `slug` here (one query, not a second) so the push deep-link can
    // address the owner app at /owner/<slug>/jobs.
    // PARITY-12 P2 — `owner_email` DOES NOT EXIST on businesses (information_schema, 21 Dec 2026: the column
    // is `email`). Selecting it failed the whole read, so industry fell back to 'retail', the push link
    // lost its slug (/owner//jobs) and the "your analysis is ready" email never sent. Read `email`.
    const { data: bizInfo, error: bizErr } = await supabaseAdmin.from('businesses').select('industry, email, slug').eq('id', bid).maybeSingle()
    if (bizErr) console.error('[process-user-task] business read failed:', bizErr.message)
    const industry = (bizInfo as { industry?: string } | null)?.industry ?? 'retail'
    const bizSlug = (bizInfo as { slug?: string } | null)?.slug ?? ''
    if (bid !== task.business_id) return NextResponse.json({ error: 'business mismatch' }, { status: 400 })
    // M46 — what the run costs is counted, and the owner's limit for this agent stops it.
    const ran = await runWithinLimit(agent, () => runJob({ taskId: task_id, businessId: bid, title: task.title as string, prompt: task.task_prompt as string, industry, goalId: spec.goal_id ?? null }))
    if ('held' in ran) throw new Error(ran.held)
    cost = ran.cost_cents
    if ('error' in ran) throw ran.error
    const result = ran.value
    const { data: stepRow, error: stepErr } = await supabaseAdmin.from('aria_user_tasks').select('steps').eq('id', task_id).maybeSingle()
    if (stepErr) console.error('[process-user-task] steps read failed:', stepErr.message)
    const doneSteps = ((stepRow?.steps ?? []) as Array<{ label: string; state: string }>).map(x => (x.state === 'active' ? { ...x, state: 'done' } : x))

    const completedAt = new Date().toISOString()
    // PARITY-12 P5 — a job the owner STOPPED (or replaced with a change) while it ran stays stopped: the
    // finished run no longer overwrites 'cancelled' with 'done', and the owner is not told it finished.
    const { data: finished, error: finishErr } = await supabaseAdmin.from('aria_user_tasks').update({
      status: 'done',
      output_id: result.outputId,
      completed_at: completedAt,
      updated_at: completedAt,
      last_run_at: completedAt,
      error_message: null,
      ...(doneSteps.length ? { steps: doneSteps, progress_step: doneSteps.length } : {}),
    }).eq('id', task_id).neq('status', 'cancelled').select('id').maybeSingle()
    if (finishErr) console.error('[process-user-task] done update failed:', finishErr.message)
    if (!finished && !finishErr) return NextResponse.json({ ok: true, cancelled: true, output_id: result.outputId })
    await recordRun(agent, true, { cost_cents: cost, output_id: result.outputId, note: result.note ?? 'Finished and saved.' })

    // OWNER-APP PH-4 — job_done pushes because the owner EXPLICITLY asked for this job (every row
    // here originates from an owner ask — the Jobs tab, chat, or a standing job they set up), which
    // is exactly the "done that the owner asked for" case the attention law permits. Job STEPS
    // never reach this line — progress updates above deliberately have no notify call at all.
    // Fire-and-forget: never blocks the job from completing.
    void notifyOwner({
      // PARITY-12 P2 — a STANDING job runs every week; keyed on its id alone the dedupe ledger would let it
      // buzz once in its life. One notification per run (job id + date) instead; one-off jobs unchanged.
      business_id: bid, subject_type: 'job', subject_id: task.schedule ? runKey(task_id, completedAt.slice(0, 10)) : task_id, reason: 'job_done',
      title: 'Aria finished: ' + (task.title as string),
      body: result.note ?? 'It’s ready to open.',
      url: '/owner/' + bizSlug + '/jobs',
    }).catch(() => {})

    if (task.notify_email) {
      const ownerEmail = (bizInfo as { email?: string } | null)?.email
      const resendKey = process.env.RESEND_API_KEY
      if (ownerEmail && resendKey) {
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + resendKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: 'Aria OS <aria@ariaos.site>',
            to: [ownerEmail],
            subject: 'Your analysis is ready: ' + result.title,
            html: '<p>Aria has finished your background task: <strong>' + result.title + '</strong>.</p><p>Log in to view your results.</p>',
          }),
        }).catch(() => {})
      }
    }

    return NextResponse.json({ ok: true, output_id: result.outputId })
  } catch (err) {
    // The owner stopped it part-way: it stays 'cancelled', and nothing is announced.
    if (err instanceof JobCancelled) return NextResponse.json({ ok: true, cancelled: true })
    console.error('[process-user-task] job failed:', task_id, (err as Error).message)
    const msg = plainJobError((err as Error).message)
    const failedAt = new Date().toISOString()
    const { data: at, error: atErr } = await supabaseAdmin.from('aria_user_tasks').select('steps').eq('id', task_id).maybeSingle()
    if (atErr) console.error('[process-user-task] steps read failed:', atErr.message)
    const { error: failErr } = await supabaseAdmin.from('aria_user_tasks').update({
      status: 'failed',
      error_message: msg,
      completed_at: failedAt,
      updated_at: failedAt,
      last_run_at: failedAt,
      steps: ((at?.steps ?? []) as Array<{ label: string; state: string }>).map(x => (x.state === 'active' ? { ...x, state: 'failed' } : x)),
    }).eq('id', task_id).neq('status', 'cancelled')
    if (failErr) console.error('[process-user-task] failure could not be recorded:', failErr.message)
    await recordRun(agent, false, { cost_cents: cost, note: msg, stopped_by_limit: msg === LIMIT_NOTE })
    // OWNER-APP PH-4 — a failed job needs a human: the work the owner delegated did NOT happen, and
    // only they can decide whether it matters. Re-reads slug here because the failure may have been
    // thrown before bizInfo was assigned in the try block.
    void (async () => {
      const { data: b } = await supabaseAdmin.from('businesses').select('slug').eq('id', bid).maybeSingle()
      await notifyOwner({
        business_id: bid, subject_type: 'job', subject_id: task_id, reason: 'job_failed',
        title: 'A job didn\'t finish',
        body: (task.title as string) + '. ' + msg,
        url: '/owner/' + ((b?.slug as string) ?? '') + '/jobs',
      })
    })().catch(() => {})
    return NextResponse.json({ ok: false, error: msg }, { status: 500 })
  }
}
