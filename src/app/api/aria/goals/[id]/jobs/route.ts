export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { recordEvent } from '@/lib/moat/recordEvent'
import { limit } from '@/lib/rate-limit'
import { parseGoalJobs } from '@/lib/aria/goals/goal-jobs'

/**
 * GAPS-1 (G3) — A GOAL CAN HAVE SEVERAL JOBS RUNNING AT ONCE.
 *   POST { jobs: "one per line" } → up to four ordinary background jobs, started together, each carrying the
 *                                   goal so its instructions and files reach the work
 *   GET                           → this goal's jobs, newest first
 * They are the same aria_user_tasks rows the Jobs tab lists, stops and changes; only `spec.goal_id` is new.
 */
const Body = z.object({ jobs: z.string().max(4000) }).passthrough()
type Ctx = { params: Promise<{ id: string }> | { id: string } }

async function goalOf(bid: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { goal: null, failed: false }
  const { data, error } = await supabaseAdmin.from('aria_goals').select('id, status').eq('id', id).eq('business_id', bid).maybeSingle()
  if (error) console.error('[goal/jobs] goal read failed:', error.message)
  return { goal: data as { id: string; status: string } | null, failed: !!error }
}
const COLS = 'id, title, status, steps, progress_step, output_id, error_message, created_at'

async function _GET(_req: Request, ctx: Ctx, { businessId: bid }: BusinessContext) {
  const { id } = await ctx.params
  const { data, error } = await supabaseAdmin.from('aria_user_tasks').select(COLS).eq('business_id', bid).eq('spec->>goal_id', id).order('created_at', { ascending: false }).limit(20)
  if (error) { console.error('[goal/jobs] read failed:', error.message); return NextResponse.json({ error: 'This goal’s jobs could not be read.' }, { status: 500 }) }
  return NextResponse.json({ jobs: data ?? [] })
}

async function _POST(req: Request, ctx: Ctx, { businessId: bid }: BusinessContext) {
  const { id } = await ctx.params
  const body = await validateBody(req, Body)
  if ('error' in body) return body.error
  const jobs = parseGoalJobs(body.data.jobs)
  if ('error' in jobs) return NextResponse.json({ error: jobs.error }, { status: 422 })
  const { goal, failed } = await goalOf(bid, id)
  if (failed) return NextResponse.json({ error: 'That goal could not be read, so nothing was started.' }, { status: 500 })
  if (!goal || goal.status === 'archived') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const rl = await limit('goal:jobs:' + bid, { requests: 5, window: '10 m', whenDown: 'refuse' })
  if (!rl.ok) return NextResponse.json({ error: 'Several jobs were started just now. Give them a few minutes.' }, { status: 429 })
  const now = new Date().toISOString()
  const { data, error } = await supabaseAdmin.from('aria_user_tasks').insert(jobs.list.map(j => ({
    business_id: bid, title: j.slice(0, 120), task_prompt: j, status: 'queued', notify_email: false, created_by: 'owner',
    spec: { goal_id: goal.id }, steps: [{ label: 'Queued', state: 'pending' }], progress_step: 0, updated_at: now,
  }))).select(COLS)
  if (error || !data?.length) { console.error('[goal/jobs] insert failed:', error?.message); return NextResponse.json({ error: 'The jobs could not be started. Try again.' }, { status: 500 }) }
  for (const t of data) {
    await recordEvent({ business_id: bid, entity_type: 'job', entity_id: t.id as string, event_type: 'job_created', actor: 'owner' })
    waitUntil(fetch((process.env.NEXT_PUBLIC_APP_URL ?? '') + '/api/aria/process-user-task', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cron-secret': process.env.CRON_SECRET ?? '' }, body: JSON.stringify({ task_id: t.id, business_id: bid }),
    }).then(() => undefined, e => console.error('[goal/jobs] dispatch failed:', (e as Error).message)))
  }
  return NextResponse.json({ jobs: data }, { status: 201 })
}
export const GET = withBusinessContext('aria/goals/jobs', _GET)
export const POST = withBusinessContext('aria/goals/jobs', _POST)
