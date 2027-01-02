import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRowsFor } from '@/lib/pos/read-all'
import { businessToday, toAESTStart } from '@/lib/date-au'

/**
 * V12 INTERRUPTION-BUDGET — how many times a day Aria may buzz the owner.
 *
 * A fixed number a day (the owner picks it; 6 unless they do). The last part of it is kept for what matters, so a
 * morning of small things cannot use up the buzz that tells them an order closes today. Anything over the number is
 * not lost: it is in Decisions straight away, and it is listed in the next brief, most important first.
 * Safety, fraud and food-safety alerts do not count and are never held, day or night.
 */
export const DEFAULT_A_DAY = 6
export const MAX_A_DAY = 20
export type Weight = 'always' | 'high' | 'normal' | 'low'

const ALWAYS = /fraud|scam|dispute|food_safety|temperature|^temp$|recall|allergen|supplier_bank|supplier_payment_details|bank_details|sign_in_watch|new_sign_in|security|safety/i
/** What kind of thing is this? Decided by its recorded kind, never by its words: a title is written by a model. */
export function weigh(d: { kind?: unknown; action_type?: unknown; category?: unknown; priority?: unknown; reason?: string }): Weight {
  if ([d.kind, d.action_type, d.category].some(k => ALWAYS.test(String(k ?? '')))) return 'always'
  if (d.priority === 'urgent' || d.reason === 'job_needs_input') return 'high'
  return d.priority === 'routine' || d.reason === 'job_done' ? 'low' : 'normal'
}
/** Kept back from smaller things: a third for what is not routine, and the last one for what is urgent. */
export function mayBuzz(used: number, aDay: number, w: Weight): boolean {
  if (w === 'always') return true
  if (w === 'high') return used < aDay
  return used < (w === 'normal' ? aDay - 1 : Math.floor((aDay * 2) / 3))
}
export const cleanADay = (n: unknown): number => (Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_A_DAY ? (n as number) : DEFAULT_A_DAY)

/** May this one go now? If the count cannot be read it goes: silence nobody chose is worse than one buzz too many. */
export async function withinAllowance(businessId: string, timezone: string | null, w: Weight, now = new Date()): Promise<boolean> {
  if (w === 'always') return true
  try {
    const [set, sent] = await Promise.all([
      supabaseAdmin.from('agent_settings').select('config').eq('business_id', businessId).eq('agent_type', 'owner_channels').limit(1).maybeSingle(),
      supabaseAdmin.from('owner_notifications').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('delivered', true).gte('sent_at', toAESTStart(businessToday(timezone, now), timezone)),
    ])
    if (set.error || sent.error || typeof sent.count !== 'number') throw new Error((set.error ?? sent.error)?.message ?? 'no count')
    return mayBuzz(sent.count, cleanADay((set.data?.config as { a_day?: unknown } | null)?.a_day), w)
  } catch (e) { console.error('[allowance] not counted, so it goes:', (e as Error).message); return true }
}

export interface Held { id: string; title: string; weight: Weight }
/** A brief is not something that was held for the brief. */
const BRIEFS = ['Your morning brief', 'Your week, from Aria']
const TOLD = ['Included in a grouped notification.', 'Included in a grouped message.']
/** What was held since yesterday and is still open, most important first. */
export async function heldSince(businessId: string, now = new Date()): Promise<Held[]> {
  const { data, error } = await supabaseAdmin.from('owner_notifications').select('id, subject_type, subject_id, reason, title, body, sent_at')
    .eq('business_id', businessId).eq('delivered', false).gte('sent_at', new Date(now.getTime() - 26 * 3_600_000).toISOString()).order('sent_at', { ascending: false }).limit(100)
  if (error) throw new Error('held messages not read: ' + error.message)
  const rows = ((data ?? []) as Array<{ id: string; subject_type: string; subject_id: string; reason: string; title: string | null; body: string | null }>).filter(r => !TOLD.includes(r.body ?? '') && !BRIEFS.includes(r.title ?? ''))
  const ids = rows.filter(r => r.subject_type === 'decision').map(r => r.subject_id)
  const open = new Map<string, Record<string, unknown>>()
  if (ids.length) {
    const { data: d, error: dErr } = await allRowsFor(ids, some => supabaseAdmin.from('aria_autopilot_actions').select('id, kind, action_type, category, priority, status').eq('business_id', businessId).in('id', some).order('id'))
    if (dErr) throw new Error('held decisions not read: ' + dErr.message)
    for (const x of d ?? []) open.set(x.id as string, x)
  }
  const rank: Record<Weight, number> = { always: 0, high: 1, normal: 2, low: 3 }
  return rows.filter(r => { const d = open.get(r.subject_id); return !d || d.status === 'pending' })
    .map(r => ({ id: r.id, title: r.title ?? 'A decision needs you', weight: weigh({ ...(open.get(r.subject_id) ?? {}), reason: r.reason }) }))
    .sort((a, b) => rank[a.weight] - rank[b.weight])
}
/** Once they have been in a brief they are told. */
export async function markTold(ids: string[]): Promise<void> {
  if (!ids.length) return
  // The body marks it as told. `delivered` stays false: no phone buzzed for it, and the count above is of buzzes.
  const { error } = await supabaseAdmin.from('owner_notifications').update({ body: TOLD[1] }).in('id', ids)
  if (error) console.error('[allowance] held messages not marked as told:', error.message)
}
export function heldText(h: Held[], most = 8): string {
  if (!h.length) return ''
  const more = h.length - most
  return `While your phone stayed quiet, ${h.length === 1 ? 'this came up' : `these ${h.length} things came up`}:\n` + h.slice(0, most).map(x => '- ' + x.title).join('\n') + (more > 0 ? `\nAnd ${more} more in Decisions.` : '')
}
