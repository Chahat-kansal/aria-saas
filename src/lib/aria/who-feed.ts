import { supabaseAdmin } from '@/lib/supabase-admin'
import { businessNow, toAESTStart, toAESTWallClock } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { loadTeamDays } from '@/lib/staff/rostered'
import { readTeamSettings } from '@/lib/staff/team-settings'
import { dayProgress, type ListDay } from '@/lib/staff/job-lists'
import { readStop, type StopReport } from '@/lib/aria/stop-all'

/**
 * G3 WHO'S-HANDLING-WHAT — one feed over three records that never met: Aria's background jobs (aria_user_tasks),
 * what each agent raised (aria_autopilot_actions), and the jobs on today's shifts. Reads only, makes nothing up:
 * a part that cannot be read is named, never shown as "nothing going on".
 */
export type State = 'working' | 'you' | 'team' | 'next' | 'done' | 'stopped'
export interface Item { id: string; who: string; by: 'aria' | 'agent' | 'team'; what: string; now: string; state: State; at: string | null; /** Who had it before. */ from: string | null; href: string | null }
export interface Feed { items: Item[]; counts: Record<State, number>; not_read: string[]; stopped: { at: string; report: StopReport | null } | null; read_at: string }

export const AGENT_WORDS: Record<string, string> = {
  reorder: 'Reorder agent', pricing: 'Pricing agent', schedule: 'Roster agent', menu_engineering: 'Menu agent', flash_revenue: 'Quiet times agent', clv: 'Regulars agent', labour_optimisation: 'Labour agent',
  waste_elimination: 'Waste agent', supplier_negotiation: 'Supplier agent', social_posts: 'Scheduled posts', bas_compliance: 'BAS agent', reputation_defence: 'Reviews agent', reconciliation: 'Bank match agent',
  customer_acquisition: 'New customers agent', inventory_financing: 'Stock finance agent', council: 'Council', connector_broker: 'Aria', aria_mcp_server: 'Your own AI',
}
export const agentWord = (t: unknown): string => AGENT_WORDS[String(t ?? '')] ?? 'Aria'

interface Task { id: string; title: string; status: string; schedule: string | null; enabled: boolean | null; steps: Array<{ label?: string; state?: string }> | null; spec: Record<string, unknown> | null; created_at: string; started_at: string | null; completed_at: string | null; last_run_at: string | null; error_message: string | null }
interface Act { id: string; title: string | null; status: string; agent_type: string | null; created_at: string; executed_at: string | null; resolved_at: string | null; expires_at: string | null; action_data: Record<string, unknown> | null }

/** Pure. */
export function buildFeed(p: { tasks: Task[]; acts: Act[]; lists: ListDay[]; own: Array<{ who: string; title: string; done_at: string | null; shift: string }>; since: string; now: Date }): Item[] {
  const out: Item[] = [], byId = new Map(p.tasks.map(t => [t.id, t]))
  const name = (t: Task) => (t.schedule ? t.title : 'Aria')
  for (const t of p.tasks) {
    const going = t.status === 'queued' || t.status === 'running', active = (t.steps ?? []).find(x => x.state === 'active')?.label
    const base = { id: 't' + t.id, who: name(t), by: (t.schedule ? 'agent' : 'aria') as Item['by'], what: t.title, from: 'You', href: '/dashboard/ask-aria?made=1' }
    if (going) out.push({ ...base, now: active ?? (t.status === 'queued' ? 'About to start' : 'Working on it'), state: 'working', at: t.started_at ?? t.created_at })
    else if (t.status === 'needs_input') out.push({ ...base, now: 'Needs an answer from you', state: 'you', at: t.created_at, from: name(t) })
    else if ((t.status === 'done' || t.status === 'failed' || t.status === 'cancelled') && (t.completed_at ?? '') >= p.since) out.push({ ...base, now: t.status === 'done' ? 'Done' : t.status === 'cancelled' ? t.error_message ?? 'Stopped' : t.error_message ?? 'Did not finish', state: t.status === 'done' ? 'done' : 'stopped', at: t.completed_at })
    else if (t.schedule && t.enabled !== false) out.push({ ...base, now: t.last_run_at ? 'Waiting for its next time' : 'Waiting for its first time', state: 'next', at: t.last_run_at })
  }
  for (const a of p.acts) {
    const src = byId.get(String(a.action_data?.source_job_id ?? '')), who = src ? name(src) : agentWord(a.agent_type)
    const base = { id: 'a' + a.id, by: 'agent' as const, what: a.title ?? 'A decision', from: null as string | null, href: '/dashboard/approvals' }
    if (a.status === 'pending' && !(a.expires_at && a.expires_at <= p.now.toISOString())) out.push({ ...base, who: 'You', from: who, now: 'Waiting for your yes or no', state: 'you', at: a.created_at })
    else if (a.status === 'approved' && (a.resolved_at ?? a.created_at) >= p.since) out.push({ ...base, who: 'You', from: who, now: 'You said yes. It is yours to do', state: 'you', at: a.resolved_at ?? a.created_at })
    else if (a.status === 'executed' && (a.executed_at ?? '') >= p.since) out.push({ ...base, who, from: 'You', now: 'Done', state: 'done', at: a.executed_at })
    else if (a.status === 'rejected' && (a.resolved_at ?? '') >= p.since) out.push({ ...base, who, from: 'You', now: 'You said no', state: 'stopped', at: a.resolved_at })
  }
  for (const l of p.lists) out.push({ id: 'l' + l.list_id + l.who, who: l.who, by: 'team', what: l.name, from: null, href: '/dashboard/staff', at: null, state: l.left.length ? 'team' : 'done', now: l.left.length ? `${l.done} of ${l.of} done. Next: ${l.left[0]}` : 'All done' })
  p.own.forEach((o, i) => out.push({ id: 'o' + o.shift + i, who: o.who, by: 'team', what: o.title, from: null, href: '/dashboard/staff', at: o.done_at, state: o.done_at ? 'done' : 'team', now: o.done_at ? 'Done' : 'Not ticked yet' }))
  const rank: Record<State, number> = { you: 0, working: 1, team: 2, next: 3, stopped: 4, done: 5 }
  return out.sort((a, b) => rank[a.state] - rank[b.state] || String(b.at ?? '').localeCompare(String(a.at ?? '')))
}

export async function readFeed(bid: string, now = new Date()): Promise<Feed> {
  const tz = await resolveBusinessTimezone(bid), day = businessNow(tz, now).date, since = toAESTStart(day, tz), not_read: string[] = []
  const recent = new Date(now.getTime() - 14 * 86_400_000).toISOString()
  const or = async <T>(what: string, none: T, f: () => Promise<T>): Promise<T> => { try { return await f() } catch (e) { console.error('[who-feed]', what, 'not read:', (e as Error).message); not_read.push(what); return none } }
  const rows = async <T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>) => { const r = await q; if (r.error) throw new Error(r.error.message); return (r.data ?? []) as T[] }
  const [tasks, acts, team, stop] = await Promise.all([
    or('Aria’s jobs', [] as Task[], () => rows<Task>(supabaseAdmin.from('aria_user_tasks').select('id, title, status, schedule, enabled, steps, spec, created_at, started_at, completed_at, last_run_at, error_message').eq('business_id', bid).order('created_at', { ascending: false }).limit(100))),
    or('what the agents raised', [] as Act[], () => rows<Act>(supabaseAdmin.from('aria_autopilot_actions').select('id, title, status, agent_type, created_at, executed_at, resolved_at, expires_at, action_data').eq('business_id', bid).gte('created_at', recent).in('status', ['pending', 'approved', 'executed', 'rejected']).order('created_at', { ascending: false }).limit(200))),
    or('today’s staff jobs', { lists: [] as ListDay[], own: [] as Array<{ who: string; title: string; done_at: string | null; shift: string }> }, async () => {
      const [t, set] = await Promise.all([loadTeamDays(bid, day, day, tz), readTeamSettings(bid)])
      if (!set.readable) throw new Error('team settings')
      const on = t.shifts.filter(x => x.published && x.source === 'roster' && x.start_time.slice(0, 10) === day), listed = new Set(set.job_lists.flatMap(l => l.items.map(i => i.id)))
      return { lists: dayProgress(on, set.job_lists), own: on.flatMap(x => (x.tasks ?? []).filter(k => !k.list && !listed.has(k.id)).map(k => ({ who: x.staff_name, title: k.title, done_at: k.done_at ?? null, shift: x.id }))) }
    }),
    or('whether you stopped everything', null, () => readStop(bid)),
  ])
  const items = buildFeed({ tasks, acts, ...team, since, now }).map(i => ({ ...i, at: i.at ? toAESTWallClock(i.at, tz).toISOString().slice(0, 16) : null }))
  const counts = { working: 0, you: 0, team: 0, next: 0, done: 0, stopped: 0 } as Record<State, number>
  for (const i of items) counts[i.state]++
  return { items, counts, not_read, stopped: stop?.stopped_at ? { at: toAESTWallClock(stop.stopped_at, tz).toISOString().slice(0, 16), report: stop.report && { ...stop.report, done_today: stop.report.done_today.map(d => ({ ...d, at: toAESTWallClock(d.at, tz).toISOString().slice(0, 16) })) } } : null, read_at: toAESTWallClock(now.toISOString(), tz).toISOString().slice(0, 16) }
}
