import { supabaseAdmin } from '@/lib/supabase-admin'
import { recordEvent } from '@/lib/moat/recordEvent'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { startOfMonthAEST } from '@/lib/date-au'
import { allRows } from '@/lib/pos/read-all'
import { capOf } from './versions'
import { AgentLimitReached, inJobScope, type JobScope } from './job-scope'

/**
 * M46 — each run of a standing job is one business_events row (the job spine that already existed), now carrying what the run cost. The
 * month's spend is the sum of those rows, and the owner's limit is checked against it before a run starts and before every model call in it.
 */
export interface RunNote { cost_cents: number | null; output_id?: string | null; note?: string | null; started_by?: string; version?: number; stopped_by_limit?: boolean }
export interface AgentRun { at: string; ok: boolean; run: RunNote | null }
export interface AgentJob { id: string; business_id: string; spec: Record<string, unknown> | null }

export async function spentThisMonth(businessId: string, jobId: string): Promise<{ cents: number; unknown: number; runs: number }> {
  const since = startOfMonthAEST(await resolveBusinessTimezone(businessId)).toISOString()
  const { data, error } = await allRows(supabaseAdmin.from('business_events').select('id, payload_summary')
    .eq('business_id', businessId).eq('entity_type', 'job').eq('entity_id', jobId).in('event_type', ['job_completed', 'job_failed']).gte('occurred_at', since).order('id'))
  if (error) throw new Error('runs not read: ' + error.message)
  let cents = 0, unknown = 0, runs = 0
  for (const r of (data ?? []) as Array<{ payload_summary: { run?: RunNote } | null }>) {
    const run = r.payload_summary?.run
    if (run?.stopped_by_limit && !run.cost_cents) continue
    runs++
    if (!run) continue // from before runs were measured
    if (run.cost_cents === null) unknown++; else cents += Number(run.cost_cents) || 0
  }
  return { cents, unknown, runs }
}

export async function runsOf(businessId: string, jobId: string, limit = 20): Promise<AgentRun[]> {
  const { data, error } = await supabaseAdmin.from('business_events').select('event_type, occurred_at, payload_summary')
    .eq('business_id', businessId).eq('entity_type', 'job').eq('entity_id', jobId).in('event_type', ['job_completed', 'job_failed'])
    .order('occurred_at', { ascending: false }).limit(limit)
  if (error) throw new Error('runs not read: ' + error.message)
  return ((data ?? []) as Array<{ event_type: string; occurred_at: string; payload_summary: { run?: RunNote } | null }>)
    .map(r => ({ at: r.occurred_at, ok: r.event_type === 'job_completed', run: r.payload_summary?.run ?? null }))
}

/** What this job may still spend this month: null = no limit, otherwise US cents (0 or less = it may not start). Throws when it cannot be worked out. */
export async function leftToSpend(job: AgentJob): Promise<number | null> {
  const cap = capOf(job.spec)
  if (cap === null) return null
  const s = await spentThisMonth(job.business_id, job.id)
  // A run whose price is not known could have been anything, so with a limit set it counts as the limit reached.
  return s.unknown > 0 ? 0 : cap - s.cents
}

export const LIMIT_NOTE = 'It did not run: it has reached the spending limit you set for this month. Raise the limit or wait for next month.'
const UNREAD_NOTE = 'It did not run: what it has spent this month could not be read, and you set a limit. It tries again at its next time.'

/** Runs the work with the owner's limit on it. Hands back why it did not run, or the work's own result with what it cost. */
export async function runWithinLimit<T>(job: AgentJob, work: () => Promise<T>): Promise<{ held: string } | { value: T; cost_cents: number | null } | { error: Error; cost_cents: number | null }> {
  let left: number | null
  try { left = await leftToSpend(job) } catch (e) { console.error('[agents] limit not checked:', (e as Error).message); return { held: UNREAD_NOTE } }
  if (left !== null && left <= 0) return { held: LIMIT_NOTE }
  const cost = (s: JobScope) => (s.unpriced > 0 ? null : Math.round(s.cents * 1000) / 1000)
  return inJobScope({ left }, async s => {
    try { return { value: await work(), cost_cents: cost(s) } }
    // A maker may catch the refusal and say something vaguer; the limit is the reason either way.
    catch (e) { return { error: left !== null && s.cents >= left ? new AgentLimitReached() : e as Error, cost_cents: cost(s) } }
  })
}

export async function recordRun(job: AgentJob, ok: boolean, run: RunNote): Promise<void> {
  const versions = job.spec?.versions as Array<{ v: number }> | undefined
  await recordEvent({
    business_id: job.business_id, entity_type: 'job', entity_id: job.id, event_type: ok ? 'job_completed' : 'job_failed', actor: 'cron',
    payload_summary: { kind: 'run', run: { ...run, note: run.note?.slice(0, 300) ?? null, started_by: (job.spec?.started_by as string) ?? 'its time', version: versions?.[versions.length - 1]?.v ?? 1 } },
  })
}
