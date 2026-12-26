export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { startPlan } from '@/lib/aria/works/start-plan'
import { loadPlan } from '@/lib/aria/works/persist'
import { toNullableUuid } from '@/lib/utils/uuid-helpers'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — the handler reads each field through its own `typeof` guard and keeps its own messages.
const PlanStepBody = z.object({ business_id: z.string().nullish() }).passthrough()

/**
 * M11B PHASE 3 — RUN AN APPROVED PLAN'S SAFE STEPS.
 *
 * Separate from approve on purpose: an approval is a fact worth recording on its own, and keeping
 * the two apart means a re-run request cannot be mistaken for a re-approval. `startPlan` asks
 * `canRun` and then claims the plan atomically, so this route being called twice runs nothing twice.
 *
 * M24 — the steps are then carried out by the durable engine, so the plan goes on when the phone closes and is not cut off at 300 seconds. This
 * route stays about 20 seconds for the result, which most plans need less than; after that it answers `running: true` and the card follows the plan.
 * `maxDuration = 300` still matters: without the engine the steps run right here, as they did before.
 */
async function _POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await ctx.params
  const planId = toNullableUuid(id)
  if (!planId) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, PlanStepBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const claimed = typeof body.business_id === 'string' ? body.business_id : ''
  if (!claimed) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz, error: bizErr } = await supabase
    .from('businesses').select('id').eq('id', claimed).eq('user_id', user.id).maybeSingle()
  if (bizErr) {
    console.error('[works/run] business lookup failed:', bizErr.message)
    return NextResponse.json({ error: 'Could not verify the business' }, { status: 500 })
  }
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const result = await startPlan(planId, claimed, user.id)

  if (!result.ok) {
    // "Already running", "not approved yet" and "already finished" are all TRUE ANSWERS, not
    // errors — a 200 with the sentence, so the surface can show it rather than a failure banner.
    const stored = await loadPlan(planId, claimed)
    return NextResponse.json({ ran: false, note: result.reason, stored })
  }

  // M11B PHASE 4 — once the run is over, the plan is reported. Reported is NOT succeeded: a plan
  // whose every step failed still gets a report, and that report is the deliverable. It is
  // generated from the step rows, so it cannot disagree with them.
  const finished = result.finished ? result.report : null
  if (finished && !finished.ok) {
    // The steps DID run — say so, and say the report could not be written, rather than losing one
    // fact to report the other.
    console.error('[works/run] could not close the plan:', finished.reason)
  }

  return NextResponse.json({
    ran: true,
    outcomes: result.outcomes,
    // M24 — true while the engine is still on it; the outcomes are then the steps done so far.
    running: !result.finished,
    run_id: result.finished ? null : result.run_id,
    report: finished?.ok ? finished.report : null,
    had_failures: finished?.ok ? finished.had_failures : null,
    report_error: finished && !finished.ok ? finished.reason : null,
    // Counted from the outcomes themselves, never tracked separately — a summary kept alongside
    // the record is a summary that can disagree with it.
    summary: {
      ran: result.outcomes.filter(o => o.result === 'ran').length,
      failed: result.outcomes.filter(o => o.result === 'failed').length,
      skipped: result.outcomes.filter(o => o.result === 'skipped').length,
    },
    stored: await loadPlan(planId, claimed),
  })
}

export const POST = withErrorCapture('aria/works/plan/run', _POST)
