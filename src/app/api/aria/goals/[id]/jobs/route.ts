export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { randomUUID } from 'node:crypto'
import { daysNamed, mergeReport, type Part, type Till } from '@/lib/aria/works/merged-report'
import { getRevenueSnapshot } from '@/lib/aria/revenue-snapshot'
import { NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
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

/** M11P4 — the jobs started together, as one report with a check by code. Put together each time it is opened, from what each job saved. */
async function merged(bid: string, goalId: string, batch: string) {
  const { data, error } = await supabaseAdmin.from('aria_user_tasks').select(COLS + ', spec').eq('business_id', bid).eq('spec->>goal_id', goalId).eq('spec->>batch', batch).order('created_at').limit(10)
  if (error) throw new Error(error.message)
  const jobs = (data ?? []) as unknown as Array<{ id: string; title: string; status: string; error_message: string | null; output_id: string | null; spec: { asked?: string[] } | null }>
  if (!jobs.length) return null
  const ids = jobs.flatMap(j => (j.output_id ? [j.output_id] : []))
  const { data: outs, error: oErr } = ids.length ? await supabaseAdmin.from('aria_task_outputs').select('id, data_snapshot, status_note').eq('business_id', bid).in('id', ids) : { data: [], error: null }
  if (oErr) throw new Error(oErr.message)
  const by = new Map((outs ?? []).map(o => [o.id as string, o as { data_snapshot: { text?: unknown } | null; status_note: string | null }]))
  const parts: Part[] = jobs.map(j => { const o = j.output_id ? by.get(j.output_id) : undefined, t = o?.data_snapshot?.text; return { id: j.id, title: j.title, status: j.status, error: j.error_message, text: typeof t === 'string' ? t : null, note: o?.status_note ?? null } })
  const till: Till = {}; let read = true
  try { for (const d of daysNamed(parts)) till[d] = Math.round((await getRevenueSnapshot(bid, d)).revenue * 100) / 100 } catch (e) { read = false; console.error('[goal/jobs] takings not checked:', (e as Error).message) }
  return mergeReport(jobs[0].spec?.asked ?? [], parts, till, read)
}

async function _GET(req: Request, ctx: Ctx, { businessId: bid }: BusinessContext) {
  const { id } = await ctx.params
  const q = validateQuery(req, z.object({ report: z.string().max(60).optional() }).passthrough())
  if ('error' in q) return q.error
  const batch = q.params.get('report')
  if (batch) {
    try { const report = await merged(bid, id, batch); return report ? NextResponse.json({ report }) : NextResponse.json({ error: 'Not found' }, { status: 404 }) } catch (e) {
      console.error('[goal/jobs] report not put together:', (e as Error).message); return NextResponse.json({ error: 'This report could not be put together just now. Try again.' }, { status: 500 })
    }
  }
  const { data, error } = await supabaseAdmin.from('aria_user_tasks').select(COLS + ', batch:spec->>batch').eq('business_id', bid).eq('spec->>goal_id', id).order('created_at', { ascending: false }).limit(20)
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
  const now = new Date().toISOString(), together = jobs.list.length > 1 ? { batch: randomUUID(), asked: jobs.list.map(j => j.slice(0, 120)) } : {}
  const { data, error } = await supabaseAdmin.from('aria_user_tasks').insert(jobs.list.map(j => ({
    business_id: bid, title: j.slice(0, 120), task_prompt: j, status: 'queued', notify_email: false, created_by: 'owner',
    spec: { goal_id: goal.id, ...together }, steps: [{ label: 'Queued', state: 'pending' }], progress_step: 0, updated_at: now,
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
