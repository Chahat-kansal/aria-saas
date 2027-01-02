export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { verifyBusinessAccess } from '@/lib/auth/verify-business-access'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { toOwnerJob } from '@/lib/owner-app/jobs'
import { waitUntil } from '@vercel/functions'
import { steerPlan } from '@/lib/aria/proactive/steer'
import { changeAgent, type AgentRow } from '@/lib/aria/agents/versions'
import { resolveMembership } from '@/lib/access/membership'
import { z } from 'zod'
import { validateOptionalBody, zId, zFlag, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// M21 B6 — cancel / steer a background job (phone app and the job strip).
const OwnerJobPatchBody = z.object({
  business_id: zId.nullish(), action: z.string().nullish(), enabled: zFlag.nullish(), note: z.string().nullish(),
}).passthrough()

type Params = { params: Promise<{ id: string }> | { id: string } }

// GET /api/owner/jobs/[id]?business_id=X — job detail incl. steps[] for polling while RUNNING,
// plus which decisions it produced (aria_autopilot_actions.action_data->>'source_job_id' = id —
// no new FK column, see migration 20260729010000's header).
async function _GET(req: Request, { params }: Params) {
  const { id } = 'then' in params ? await params : params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id')
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const denied = await verifyBusinessAccess(user.id, business_id)
  if (denied) return denied

  const { data: row } = await supabase.from('aria_user_tasks').select('*').eq('id', id).eq('business_id', business_id).maybeSingle()
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: producedRows } = await allRows(supabase
    .from('aria_autopilot_actions')
    .select('id, title, domain, status')
    .eq('business_id', business_id)
    .contains('action_data', { source_job_id: id }).order('id'))

  return NextResponse.json({ job: toOwnerJob(row), produced_decisions: producedRows ?? [] })
}

// PATCH /api/owner/jobs/[id] { business_id, action:'cancel' } or { business_id, enabled:boolean }
async function _PATCH(req: Request, { params }: Params) {
  const { id } = 'then' in params ? await params : params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bodyParse = await validateOptionalBody(req, OwnerJobPatchBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as { business_id?: string; action?: 'cancel' | 'steer'; enabled?: boolean; note?: string }
  const { business_id } = body
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const denied = await verifyBusinessAccess(user.id, business_id)
  if (denied) return denied

  // M46 — a standing job is an agent the owner hired: only the owner or a manager they linked may stop, start or change it.
  if (!(await resolveMembership(user.id, business_id))) {
    const { data: standing, error: readErr } = await supabaseAdmin.from('aria_user_tasks').select('schedule').eq('id', id).eq('business_id', business_id).maybeSingle()
    if (readErr) return NextResponse.json({ error: 'That was not saved. Try again.' }, { status: 503 })
    if (standing?.schedule) return NextResponse.json({ error: 'Only the owner or a manager can change this.' }, { status: 403 })
  }

  // PARITY-12 P5 — STEER a job from the phone: "change it" mid-flight. Additive: cancel / enabled are unchanged.
  if (body.action === 'steer') return steerJob(id, business_id, String(body.note ?? ''))

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (body.action === 'cancel') update.status = 'cancelled'
  if (typeof body.enabled === 'boolean') update.enabled = body.enabled
  if (Object.keys(update).length === 1) return NextResponse.json({ error: 'action or enabled required' }, { status: 400 })

  const { data: updated, error } = await supabaseAdmin
    .from('aria_user_tasks').update(update).eq('id', id).eq('business_id', business_id).select('*').maybeSingle()
  if (error || !updated) return NextResponse.json({ error: error?.message ?? 'Not found' }, { status: 404 })

  return NextResponse.json({ job: toOwnerJob(updated) })
}

/**
 * PARITY-12 P5 — apply the owner's change to a job (see lib/aria/proactive/steer.ts for the rule):
 *   queued      → the prompt is amended in place; the runner reads it when it starts
 *   standing    → the prompt is amended for every future run
 *   running / needs_input → this run is CANCELLED (the runner now respects that) and a new run starts with
 *                 the change; the response says restarted:true and carries the new job
 */
async function steerJob(id: string, business_id: string, note: string): Promise<NextResponse> {
  const { data: row, error } = await supabaseAdmin.from('aria_user_tasks').select('*').eq('id', id).eq('business_id', business_id).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const plan = steerPlan(row as { status: string; schedule: string | null; task_prompt: string; spec: Record<string, unknown> | null }, note, new Date())
  if ('error' in plan) return NextResponse.json({ error: plan.error }, { status: 409 })
  const now = new Date().toISOString()
  if (plan.mode === 'amend') {
    // M46 — a change to a standing job is a new version of it, so the owner can go back.
    const versioned = row.schedule ? changeAgent({ ...(row as AgentRow), spec: plan.spec }, { task_prompt: plan.prompt }, 'owner', note.trim().slice(0, 160), new Date()) : null
    const { data: up, error: upErr } = await supabaseAdmin.from('aria_user_tasks')
      .update({ task_prompt: plan.prompt, spec: versioned?.spec ?? plan.spec, updated_at: now }).eq('id', id).eq('business_id', business_id).select('*').maybeSingle()
    if (upErr || !up) return NextResponse.json({ error: upErr?.message ?? 'Not found' }, { status: 409 })
    return NextResponse.json({ job: toOwnerJob(up), restarted: false })
  }
  const { error: cErr } = await supabaseAdmin.from('aria_user_tasks')
    .update({ status: 'cancelled', error_message: 'Replaced by your change', completed_at: now, updated_at: now })
    .eq('id', id).eq('business_id', business_id).in('status', ['running', 'needs_input'])
  if (cErr) return NextResponse.json({ error: cErr.message }, { status: 500 })
  const { data: fresh, error: iErr } = await supabaseAdmin.from('aria_user_tasks').insert({
    business_id, title: (row.title as string), task_prompt: plan.prompt, spec: plan.spec, status: 'queued',
    notify_email: row.notify_email !== false, created_by: 'owner', steps: [{ label: 'Restarting with your change', state: 'pending' }], progress_step: 0, updated_at: now,
  }).select('*').maybeSingle()
  if (iErr || !fresh) return NextResponse.json({ error: iErr?.message ?? 'Could not restart the job' }, { status: 500 })
  waitUntil(fetch((process.env.NEXT_PUBLIC_APP_URL ?? '') + '/api/aria/process-user-task', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cron-secret': process.env.CRON_SECRET ?? '' },
    body: JSON.stringify({ task_id: fresh.id, business_id }),
  }).catch(() => {}))
  return NextResponse.json({ job: toOwnerJob(fresh), restarted: true })
}

export const GET = withErrorCapture('owner/jobs/[id]', _GET)
export const PATCH = withErrorCapture('owner/jobs/[id]', _PATCH)
