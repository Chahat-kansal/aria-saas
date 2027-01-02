/**
 * ARIA-PHONE-9 — what Aria remembers about working for him: how much she asks, what has earned trust, what he showed her, and what she did.
 * No new table. The settings are one agent_settings row (enabled=false, so no agent or cron reads it, as owner_capabilities does); each job she did is an aria_action_log row, as an errand is.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { readShown, type Lesson } from './teach'
import { isRope, readTrust, type Rope, type Trusted } from './trust'

export const ROW = 'owner_helper', JOB = 'phone_job', MOST_LESSONS = 30
export interface Book { rope: Rope; trust: Trusted[]; lessons: Lesson[] }
export function readBook(config: unknown): Book {
  const c = (config && typeof config === 'object' ? config : {}) as Record<string, unknown>
  return { rope: isRope(c.rope) ? c.rope : 'usual', trust: readTrust(c.trust), lessons: (Array.isArray(c.lessons) ? c.lessons : []).slice(0, MOST_LESSONS).flatMap(x => { const l = x as Partial<Lesson> | null, steps = readShown(l?.steps); return l && typeof l.id === 'string' && typeof l.name === 'string' && l.name && steps.length ? [{ id: l.id, name: l.name.slice(0, 50), steps, at: String(l.at ?? '') }] : [] }) }
}
/** Null: it could not be read. Then nothing is trusted and nothing may be written over it. */
export async function loadBook(businessId: string, db = supabaseAdmin): Promise<Book | null> {
  const { data, error } = await db.from('agent_settings').select('config').eq('business_id', businessId).eq('agent_type', ROW).limit(1).maybeSingle()
  if (error) { console.error('[owner/helper] not read:', error.message); return null }
  return readBook((data as { config?: unknown } | null)?.config)
}
export async function saveBook(businessId: string, b: Book, db = supabaseAdmin): Promise<boolean> {
  const { error } = await db.from('agent_settings').upsert({ business_id: businessId, agent_type: ROW, enabled: false, config: JSON.parse(JSON.stringify(b)), updated_at: new Date().toISOString() }, { onConflict: 'business_id,agent_type' })
  if (error) console.error('[owner/helper] not saved:', error.message)
  return !error
}

export interface Did { id: string; goal: string; where: 'aria' | 'web'; how: string; say: string; steps: string[]; at: string }
export interface Undoable { id: string; what: string; at: string }
const row = (r: Record<string, unknown>): Did => { const a = (r.after_state ?? {}) as Record<string, unknown>; return { id: String(r.id), goal: String(r.message_excerpt ?? ''), where: a.where === 'web' ? 'web' : 'aria', how: String(a.how ?? ''), say: String(a.say ?? ''), steps: (Array.isArray(a.steps) ? a.steps : []).map(String), at: String(r.executed_at) } }
export async function writeDid(p: { businessId: string; userId: string; goal: string; where: 'aria' | 'web'; how: string; say: string; steps: string[] }, db = supabaseAdmin): Promise<boolean> {
  const { error } = await db.from('aria_action_log').insert({ business_id: p.businessId, user_id: p.userId, action_type: JOB, entity_type: p.where === 'web' ? 'website' : 'screen', entity_ids: [], before_state: {}, after_state: { where: p.where, how: p.how, say: p.say, steps: p.steps }, triggered_by: 'owner', message_excerpt: p.goal, executed_at: new Date().toISOString() })
  if (error) console.error('[owner/helper] job not written down:', error.message)
  return !error
}
export async function listDid(businessId: string, since?: string, db = supabaseAdmin): Promise<Did[] | null> {
  let q = db.from('aria_action_log').select('id, message_excerpt, after_state, executed_at').eq('business_id', businessId).eq('action_type', JOB)
  if (since) q = q.gte('executed_at', since)
  const { data, error } = await q.order('executed_at', { ascending: false }).limit(30)
  if (error) { console.error('[owner/helper] history not read:', error.message); return null }
  return (data ?? []).map(r => row(r as Record<string, unknown>))
}
/** Changes of the last hour that can be put back (lib/undo), whoever made them on a screen. */
export async function listUndo(businessId: string, db = supabaseAdmin): Promise<Undoable[] | null> {
  const { data, error } = await db.from('aria_action_log').select('id, after_state, executed_at, rolled_back_at').eq('business_id', businessId).gte('executed_at', new Date(Date.now() - 3600_000).toISOString()).order('executed_at', { ascending: false }).limit(60)
  if (error) { console.error('[owner/helper] undo list not read:', error.message); return null }
  return (data ?? []).flatMap(r => { const a = r.after_state as { undoable?: boolean; changes?: unknown } | null, c = Array.isArray(a?.changes) ? a.changes.map(String) : []; return !r.rolled_back_at && a?.undoable === true && c.length ? [{ id: String(r.id), what: c[0] + (c.length > 1 ? ', and ' + (c.length - 1) + ' more' : ''), at: String(r.executed_at) }] : [] }).slice(0, 12)
}

/** "What did I miss": only what is on record, said in order of what needs him. Null for a part that could not be read, and it says so. */
export function missed(p: { waiting: { title: string }[] | null; done: { title: string; failed: boolean }[] | null; did: Did[] | null }): string {
  const out: string[] = [], n = (k: number, one: string, many: string) => (k === 1 ? one : k + ' ' + many)
  if (p.waiting === null) out.push('I couldn’t read what is waiting for you.')
  else out.push(p.waiting.length ? (p.waiting.length === 1 ? 'One thing is waiting for you' : p.waiting.length + ' things are waiting for you') + ': ' + p.waiting.slice(0, 2).map(w => w.title.replace(/[.]+$/, '')).join('; ') + (p.waiting.length > 2 ? '; and ' + n(p.waiting.length - 2, 'one more', 'more') : '') + '.' : 'Nothing is waiting for you.')
  if (p.done === null) out.push('I couldn’t read my background jobs.')
  else { const good = p.done.filter(d => !d.failed), bad = p.done.filter(d => d.failed); if (good.length) out.push('In the last day I finished ' + good.slice(0, 2).map(d => d.title).join(' and ') + (good.length > 2 ? ' and ' + (good.length - 2) + ' more' : '') + '.'); if (bad.length) out.push((bad.length === 1 ? 'One job' : bad.length + ' jobs') + ' did not finish: ' + bad.slice(0, 2).map(d => d.title).join(' and ') + '.') }
  if (p.did?.length) out.push('In front of you I did ' + n(p.did.length, 'one job', 'jobs') + '.')
  return out.join(' ')
}
