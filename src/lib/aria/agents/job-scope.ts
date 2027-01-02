import { AsyncLocalStorage } from 'node:async_hooks'
import { laneHook } from '@/lib/db/lane-hook'
import { exactCostCents, isPricedModel } from '@/lib/aria/cost'

/**
 * M46 — ONE RUN OF ONE AGENT: what it spends, and a practice run that cannot do anything.
 *
 * About 175 places write to aria_ai_calls and a job can reach any of them, so the meter sits under all of them: every database write goes
 * through supabase-fresh.ts, which asks laneHook.write first. Inside a run, a row for aria_ai_calls is priced and counted. In a practice
 * run every other write is refused there, whatever the job's code tries, so "does nothing" does not depend on each job remembering.
 */
export interface JobScope {
  practice: boolean
  /** US cents spent by this run so far. */
  cents: number
  /** Calls whose price is not known. */
  unpriced: number
  /** US cents this run may still spend. Null = the owner set no limit. */
  left: number | null
  /** Practice only: what the job tried to write. */
  held: string[]
}
export class AgentLimitReached extends Error {
  constructor() { super('Stopped: this agent reached the spending limit you set for the month.') }
}

const scope = new AsyncLocalStorage<JobScope>()
export const jobScope = (): JobScope | undefined => scope.getStore()
export const isPracticeRun = (): boolean => scope.getStore()?.practice === true

export async function inJobScope<T>(o: { practice?: boolean; left?: number | null }, work: (s: JobScope) => Promise<T>): Promise<T> {
  const s: JobScope = { practice: o.practice === true, cents: 0, unpriced: 0, left: o.left ?? null, held: [] }
  return scope.run(s, () => work(s))
}

/** Called before every model call (ai/gateway.ts). A limit is checked between calls: the one already running is not cut off. */
export async function agentMaySpend(): Promise<void> {
  const s = scope.getStore()
  if (!s) return
  if (s.practice) throw new Error('A practice run does not use paid AI.')
  if (s.left !== null && (s.cents >= s.left || s.unpriced > 0)) throw new AgentLimitReached()
}

const num = (v: unknown) => Number(v) || 0
function meter(s: JobScope, body: unknown): void {
  let rows: unknown
  try { rows = JSON.parse(String(body ?? '')) } catch { s.unpriced++; return }
  for (const r of (Array.isArray(rows) ? rows : [rows]) as Array<Record<string, unknown>>) {
    const model = String(r.model_id ?? '')
    const cents = Math.max(num(r.cost_usd_cents), num(r.cost_usd_micros) / 10_000, exactCostCents(model, num(r.input_tokens), num(r.output_tokens), num(r.cache_read_tokens), num(r.cache_write_tokens)))
    if (cents === 0 && !isPricedModel(model) && num(r.input_tokens) + num(r.output_tokens) > 0) s.unpriced++
    s.cents += cents
  }
}

laneHook.write = (url, init) => {
  const s = scope.getStore()
  if (!s) return null
  const table = /\/rest\/v1\/([a-z0-9_/]+)/i.exec(url)?.[1] ?? null
  if (table === 'aria_ai_calls' && init.method === 'POST') { meter(s, init.body); return null }
  if (!s.practice) return null
  s.held.push(table ?? 'file')
  // A function or a file may change anything, so it is an error there, not a quiet nothing.
  return !table || table.startsWith('rpc/')
    ? new Response(JSON.stringify({ message: 'A practice run changes nothing.', code: 'practice' }), { status: 403, headers: { 'content-type': 'application/json' } })
    : new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })
}
