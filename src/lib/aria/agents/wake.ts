import { supabaseAdmin } from '@/lib/supabase-admin'
import { eventOf, lookFor, type AgentEvent, type EventState } from './events'

/**
 * V13 — AN AGENT WAKES WHEN THE THING HAPPENS. A bill, a new review, low stock or a missed clock-in is looked for every five minutes, only for shops
 * with an agent waiting on it, and the hourly scan still looks too. What was seen is saved before the agent runs, on the row as it was read, so the two
 * never start it twice for the same thing.
 *
 * The database is small, so: one event looked at per shop each time, the longest unchecked first; stock is counted only when something was sold or
 * moved since the last look; and a shop starts at most MAX_AN_HOUR. Over that nothing is lost: what was seen is not saved, so it starts later.
 */
export const MAX_AN_HOUR = 6
/** The same agent is not started again within this. Ten bills photographed in a row are one start. */
export const REST_MIN = 10
export interface EventJob { id: string; business_id: string; schedule: string | null; enabled: boolean | null; last_run_at: string | null; spec: unknown }
type Spec = Record<string, unknown> & { event_state?: EventState | null }
const specOf = (j: EventJob) => (j.spec ?? {}) as Spec
const lastLook = (j: EventJob) => specOf(j).event_state?.since ?? ''

/** Pure: which agents to look at now. `quick` is the five-minute tick; the hourly scan looks at them all. */
export function turnsFor<T extends EventJob>(jobs: readonly T[], now: Date, quick: boolean): T[] {
  const on = jobs.filter(j => eventOf(j.schedule) && j.enabled !== false)
  if (!quick) return on
  const rested = on.filter(j => !j.last_run_at || now.getTime() - Date.parse(j.last_run_at) >= REST_MIN * 60_000), out: T[] = []
  for (const shop of new Set(on.map(j => j.business_id))) {
    const ran = on.filter(j => j.business_id === shop && j.last_run_at && now.getTime() - Date.parse(j.last_run_at) < 3_600_000).length
    if (ran >= MAX_AN_HOUR) continue
    const event = rested.filter(j => j.business_id === shop).sort((a, b) => lastLook(a).localeCompare(lastLook(b)))[0]
    if (event) out.push(event)
  }
  return out
}

/** Nothing sold and nothing moved since the last look: the stock is what it was. Unreadable counts as moved. */
async function stockMoved(businessId: string, since: string | undefined): Promise<boolean> {
  if (!since || Number.isNaN(Date.parse(since))) return true
  for (const table of ['pos_sales', 'pos_stock_adjustments'] as const) {
    const { data, error } = await supabaseAdmin.from(table).select('id').eq('business_id', businessId).gt('created_at', since).limit(1)
    if (error || data?.length) return true
  }
  return false
}

/** Looks, keeps what was seen, and gives back the agents to start, each with what started it. */
export async function lookForEvents<T extends EventJob>(jobs: readonly T[], now: Date, quick: boolean): Promise<{ start: T[]; looked: number }> {
  const start: T[] = []; let looked = 0
  for (const job of turnsFor(jobs, now, quick)) {
    const event = eventOf(job.schedule) as AgentEvent, spec = specOf(job), was = spec.event_state ?? null
    try {
      if (quick && event === 'low_stock' && was && !(await stockMoved(job.business_id, was.since))) continue
      looked++
      const look = await lookFor(job.business_id, event, was, now)
      const next: Spec = { ...spec, event_state: look.state, ...(look.fire ? { started_by: look.what } : {}) }
      const q = supabaseAdmin.from('aria_user_tasks').update({ spec: next }).eq('id', job.id).eq('schedule', job.schedule as string)
      const { data: kept, error } = await (was?.since ? q.eq('spec->event_state->>since', was.since) : q.is('spec->event_state->>since', null)).select('id')
      if (error || !kept?.length) { console.error('[wake] what an agent saw was not saved, so it was not started:', error?.message ?? 'looked at meanwhile'); continue }
      if (look.fire) start.push({ ...job, spec: next })
    } catch (e) { console.error('[wake] event not checked:', (e as Error).message) }
  }
  return { start, looked }
}
