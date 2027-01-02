export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { recordEvent } from '@/lib/moat/recordEvent'
import { isScheduleDueNow } from '@/lib/aria/proactive/schedule'
import { runPreparedDraft } from '@/app/api/cron/standing-jobs-scan/prepared-draft'
import { eventOf, lookFor, type EventState } from '@/lib/aria/agents/events'
import { stoppedShops } from '@/lib/aria/stop-all'
import { runRoleSkill } from '@/app/api/cron/standing-jobs-scan/role-skill'

// OWNER-APP PH-2, Part A — standing jobs run on this DAILY scan (RULE 4: daily max, never
// sub-daily), folded into the existing h06 dispatcher rather than a new cron entry. Day-level
// granularity only: a schedule like 'sun_20:00' is checked as "is today Sunday, and did this job
// not already run today" — the stated hour is a display label for when the owner should expect
// results (matches this codebase's own onUTCDate(1)-style monthly gating convention, extended to
// day-of-week), not a strict cron-precision requirement this scan needs to hit exactly.
//
// Re-runs standing jobs through the SAME execution path one-shot jobs use
// (api/aria/process-user-task/generateDeliverable) — no second runner. Each due job is reset to
// 'queued' and dispatched exactly like a fresh ask, just triggered by this scan instead of the
// phone.
async function _GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  // PARITY-12 P2 — `spec` added to the select (the prepared-draft branch reads it).
  const { data: allStanding, error: jobsErr } = await supabaseAdmin
    .from('aria_user_tasks')
    .select('id, business_id, schedule, enabled, last_run_at, task_prompt, title, spec')
    .not('schedule', 'is', null)
  if (jobsErr) return NextResponse.json({ ok: false, error: jobsErr.message }, { status: 500 })
  // M11P3 — a shop that stopped everything is left alone. Cannot tell which? Then none run this hour.
  let halted: Set<string>
  try { halted = await stoppedShops((allStanding ?? []).map(j => j.business_id as string)) } catch (e) { return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 }) }
  const standingJobs = (allStanding ?? []).filter(j => !halted.has(j.business_id as string))

  // PARITY-12 P2 — HOUR-AWARE and VENUE-LOCAL. This scan now runs from every hourly dispatcher, so a
  // "Monday 7am" job fires on the first tick at/after 7am in the venue's own zone (it used to run at the
  // single h06 UTC dispatch — Monday 5pm Melbourne). Run-once-per-venue-day keeps it idempotent across
  // ticks. `isStandingJobDueToday` (owner-app/jobs.ts, UTC, day-level) is kept and still exported; it is no
  // longer this scan's gate.
  const bizIds = [...new Set((standingJobs ?? []).map(j => j.business_id as string))]
  const tzById = new Map<string, string | null>()
  if (bizIds.length) {
    const { data: biz, error: bizErr } = await supabaseAdmin.from('businesses').select('id, timezone').in('id', bizIds)
    if (bizErr) console.error('[standing-jobs-scan] timezone read failed (default zone used):', bizErr.message)
    for (const b of biz ?? []) tzById.set(b.id as string, (b.timezone as string | null) ?? null)
  }
  const now = new Date()
  const due = (standingJobs ?? []).filter(j => isScheduleDueNow(
    { schedule: j.schedule as string | null, enabled: j.enabled as boolean, last_run_at: j.last_run_at as string | null },
    tzById.get(j.business_id as string) ?? null,
    now,
  ))

  // M45 — agents that start when something happens. What was seen is saved before the run, so the same bill never starts it twice.
  let looked = 0
  for (const job of standingJobs ?? []) {
    const event = eventOf(job.schedule as string | null)
    if (!event || job.enabled === false) continue
    looked++
    try {
      const spec = (job.spec ?? {}) as Record<string, unknown>
      const look = await lookFor(job.business_id as string, event, (spec.event_state as EventState | undefined) ?? null, now)
      const next: Record<string, unknown> = { ...spec, event_state: look.state, ...(look.fire ? { started_by: look.what } : {}) }
      const { data: kept, error: keepErr } = await supabaseAdmin.from('aria_user_tasks').update({ spec: next }).eq('id', job.id).eq('schedule', job.schedule as string).select('id')
      if (keepErr || !kept?.length) { console.error('[standing-jobs-scan] what an agent saw was not saved, so it was not started:', keepErr?.message ?? 'changed meanwhile'); continue }
      if (look.fire) due.push({ ...job, spec: next })
    } catch (e) { console.error('[standing-jobs-scan] event not checked:', (e as Error).message) }
  }

  let fired = 0
  for (const job of due) {
    const nowIso = now.toISOString()
    // Reset to queued + bump last_run_at up front, so a scan re-run this same hour (Vercel
    // retries, dispatcher re-invocation) never double-fires the same job twice in one day.
    await supabaseAdmin.from('aria_user_tasks').update({
      status: 'queued', last_run_at: nowIso, updated_at: nowIso,
      steps: [{ label: 'Queued', state: 'pending' }], progress_step: 0,
    }).eq('id', job.id)
    await recordEvent({ business_id: job.business_id as string, entity_type: 'job', entity_id: job.id as string, event_type: 'job_created', actor: 'cron' })

    // PARITY-12 P2 — a PREPARED-NOT-SENT draft ("every Monday draft the supplier order") runs the real
    // generator here, in the cron (WALL 8: only a cron may hand an agent the service-role client). The
    // drafts land in Decisions / purchase_order_drafts as pending; nothing is sent.
    const spec = (job.spec ?? {}) as { kind?: string; draft?: string; skill?: string }
    // OTHER-AI-45 P4 — a NAMED ROLE ("The Closer") runs its built-in job skill here; drafts/proposals only.
    if (spec.kind === 'role_skill') {
      await runRoleSkill({ id: job.id as string, business_id: job.business_id as string, title: job.title as string, spec })
      fired++
      continue
    }
    if (spec.kind === 'prepared_draft') {
      await runPreparedDraft({ id: job.id as string, business_id: job.business_id as string, title: job.title as string, task_prompt: job.task_prompt as string, draft: spec.draft ?? 'other', spec })
      fired++
      continue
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
    fired++
  }

  return NextResponse.json({ ok: true, scanned: (standingJobs ?? []).length, fired, looked })
}

export const GET = withErrorCapture('cron/standing-jobs-scan', _GET)
