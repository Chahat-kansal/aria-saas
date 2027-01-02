import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { businessToday, toAESTStart } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'

/**
 * M11P3 — ONE BUTTON THAT STOPS EVERYTHING ARIA IS DOING FOR THIS SHOP, NOW.
 *
 * Order matters: the stop is written down first, so nothing new starts while the running jobs are being ended.
 *   asks it      every agent, scheduled posts, the council (lib/agents/switch.ts) · standing jobs · campaigns,
 *                between one text and the next · birthday and we-miss-you texts · invoice reminders · replies Aria
 *                sends by herself
 *   keeps going  the till, bookings, orders, alerts, and anything a person does themselves: asking a question,
 *                approving, sending, starting a job
 * It says what had already happened, because a text that went is gone. Nothing starts again until the owner says so.
 */
export const DOC = 'aria_stop' as const
export interface StoppedJob { title: string; got_to: string | null; steps_done: number; steps: number }
export interface StopReport { jobs: StoppedJob[]; waiting_texts: number; held_posts: number; done_today: Array<{ what: string; at: string }>; done_more: number; not_read: string[] }
export interface StopDoc { stopped_at: string | null; by: string | null; report: StopReport | null }

export function normaliseStop(raw: unknown): StopDoc {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Partial<StopDoc>
  return { stopped_at: typeof d.stopped_at === 'string' ? d.stopped_at : null, by: typeof d.by === 'string' ? d.by : null, report: d.report && typeof d.report === 'object' ? d.report : null }
}
export const readStop = async (bid: string): Promise<StopDoc> => normaliseStop((await loadDoc(bid, DOC)).config)

/** Has the owner stopped Aria? "Could not check" counts as yes: that is no reason to message a customer. */
export async function ariaStopped(bid: string): Promise<boolean> {
  try { return (await readStop(bid)).stopped_at !== null } catch (e) { console.error('[stop-all] could not be read, so nothing runs by itself:', (e as Error).message); return true }
}
/** For a job over many shops: the ones that are stopped. Throws when it cannot be read. */
export async function stoppedShops(ids: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>(), all = [...new Set(ids)]
  for (let i = 0; i < all.length; i += 100) {
    const { data, error } = await supabaseAdmin.from('agent_settings').select('business_id, config').eq('agent_type', DOC).in('business_id', all.slice(i, i + 100))
    if (error) throw new Error('which shops are stopped could not be read: ' + error.message)
    for (const r of data ?? []) if (normaliseStop(r.config).stopped_at) out.add(r.business_id as string)
  }
  return out
}

interface TaskRow { id: string; title: string; steps: Array<{ label?: string; state?: string }> | null }
const jobLine = (t: TaskRow): StoppedJob => {
  const s = Array.isArray(t.steps) ? t.steps : []
  return { title: t.title, got_to: s.find(x => x.state === 'active')?.label ?? null, steps_done: s.filter(x => x.state === 'done').length, steps: s.length }
}

export async function stopEverything(bid: string, userId: string, now = new Date()): Promise<StopDoc> {
  const at = now.toISOString()
  const first = await mutateDoc(bid, DOC, normaliseStop, d => (d.stopped_at ? { doc: d, result: false } : { doc: { stopped_at: at, by: userId, report: null }, result: true }))
  if (first.result === false && first.doc.report) return first.doc // pressed twice: the first answer stands

  const report: StopReport = { jobs: [], waiting_texts: 0, held_posts: 0, done_today: [], done_more: 0, not_read: [] }
  const { data: jobs, error } = await supabaseAdmin.from('aria_user_tasks')
    .update({ status: 'cancelled', error_message: 'You stopped everything', completed_at: at, updated_at: at }).eq('business_id', bid).in('status', ['queued', 'running', 'needs_input']).select('id, title, steps')
  if (error) { console.error('[stop-all] running jobs not stopped:', error.message); report.not_read.push('the jobs that were running') }
  report.jobs = ((jobs ?? []) as TaskRow[]).map(jobLine)

  const tz = await resolveBusinessTimezone(bid).catch(() => 'Australia/Melbourne'), from = toAESTStart(businessToday(tz, now), tz)
  const [texts, posts, acts, made] = await Promise.all([
    supabaseAdmin.from('campaign_recipients').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('status', 'pending').is('error_message', null),
    supabaseAdmin.from('social_posts').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('status', 'scheduled'),
    supabaseAdmin.from('aria_autopilot_actions').select('title, executed_at').eq('business_id', bid).eq('status', 'executed').gte('executed_at', from).order('executed_at', { ascending: false }).limit(60),
    supabaseAdmin.from('aria_user_tasks').select('title, completed_at').eq('business_id', bid).eq('status', 'done').gte('completed_at', from).order('completed_at', { ascending: false }).limit(60),
  ])
  for (const [r, what] of [[texts, 'texts still waiting'], [posts, 'posts still waiting'], [acts, 'what was done today'], [made, 'what was made today']] as const) if (r.error) { console.error('[stop-all]', what, 'not read:', r.error.message); report.not_read.push(what) }
  report.waiting_texts = texts.count ?? 0; report.held_posts = posts.count ?? 0
  const done = [
    ...(acts.data ?? []).map(a => ({ what: String(a.title ?? 'Something you approved'), at: String(a.executed_at) })),
    ...(made.data ?? []).map(a => ({ what: 'Made: ' + String(a.title ?? 'a job'), at: String(a.completed_at) })),
  ].sort((a, b) => b.at.localeCompare(a.at))
  report.done_today = done.slice(0, 10); report.done_more = Math.max(0, done.length - 10)
  return (await mutateDoc(bid, DOC, normaliseStop, d => ({ doc: d.stopped_at ? { ...d, report } : d }))).doc
}

/** Everything may run again from its next time. Jobs that were ended stay ended; texts that were waiting carry on. */
export async function startAgain(bid: string): Promise<StopDoc> {
  const { doc } = await mutateDoc(bid, DOC, normaliseStop, () => ({ doc: { stopped_at: null, by: null, report: null } }))
  return doc
}
