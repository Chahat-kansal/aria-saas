/**
 * TEAM-5 — who changed what on a week's roster, and when. Every save of a week goes through roster-store.ts, which compares the week before and
 * after and writes one line per change to audit_logs, so a swap, a claimed shift or a manager's edit is there as well as the owner's own.
 * Why someone is absent is never written: it can be their health, and a manager reads this too.
 */
import type { ShiftEntry } from './roster'
import { areasOf, partsOf } from './shift-parts'

export interface Author { user_id: string | null; name: string }
export interface Change { staff: string; day: string; what: string }
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const time = (t: string) => { const h = Number(t.slice(11, 13)), m = t.slice(14, 16); return `${h % 12 || 12}${m === '00' ? '' : ':' + m} ${h < 12 ? 'am' : 'pm'}` }
const span = (s: Pick<ShiftEntry, 'start_time' | 'end_time'>) => `${time(s.start_time)} to ${time(s.end_time)}`
const dayOf = (s: Pick<ShiftEntry, 'start_time'>) => s.start_time.slice(0, 10)
const dow = (d: string) => `${DAYS[new Date(d + 'T12:00:00Z').getUTCDay()]} ${Number(d.slice(8, 10))}`

/** One line for each thing that is different. A shift that is the same says nothing, and neither does a staff member's own answer. */
export function rosterChanges(before: ShiftEntry[], after: ShiftEntry[]): Change[] {
  const was = new Map(before.map(s => [s.id, s])), now = new Map(after.map(s => [s.id, s])), out: Change[] = []
  const say = (s: ShiftEntry, what: string) => out.push({ staff: s.staff_name, day: dayOf(s), what })
  for (const s of after) {
    const b = was.get(s.id)
    if (!b) { say(s, `added, ${span(s)}`); continue }
    if (b.staff_member_id !== s.staff_member_id) say(s, `given ${b.staff_name}’s shift, ${span(s)}`)
    if (dayOf(b) !== dayOf(s)) say(s, `moved from ${dow(dayOf(b))}, now ${span(s)}`)
    else if (span(b) !== span(s)) say(s, `${span(b)} changed to ${span(s)}`)
    if ((Number(b.break_minutes) || 0) !== (Number(s.break_minutes) || 0)) say(s, `break ${Number(b.break_minutes) || 0} min changed to ${Number(s.break_minutes) || 0} min`)
    else if ((b.break_at ?? '') !== (s.break_at ?? '') && s.break_at) say(s, `break now at ${time('0000-00-00T' + s.break_at)}`)
    const a1 = areasOf(b).map(a => a.name).join(' then '), a2 = areasOf(s).map(a => a.name).join(' then ')
    if (a1 !== a2) say(s, a2 ? `area is now ${a2}` : 'area taken off')
    else if (partsOf(b).parts.length !== partsOf(s).parts.length && !a1) say(s, 'parts of the shift changed')
    if ((b.notes ?? '') !== (s.notes ?? '')) say(s, s.notes ? 'comment changed' : 'comment taken off')
    if (!!b.locked !== !!s.locked) say(s, s.locked ? 'locked' : 'unlocked')
    if (!!b.absent !== !!s.absent) say(s, s.absent ? 'marked absent' : 'no longer marked absent')
  }
  for (const s of before) if (!now.has(s.id)) say(s, `taken off, was ${span(s)}`)
  return out.sort((x, y) => x.day.localeCompare(y.day) || x.staff.localeCompare(y.staff))
}

const KEEP = 80
export interface HistoryEntry { at: string; by: string; published: boolean; changes: Change[]; more: number }
/** Written after the week is saved. It never undoes a save: a failure is logged, and the drawer says the list may be short. */
export async function recordChanges(i: { businessId: string; rosterId: string; week: string; before: ShiftEntry[]; after: ShiftEntry[]; published: boolean; wasPublished: boolean; by: Author | undefined }): Promise<void> {
  try {
    const changes = rosterChanges(i.before, i.after)
    if (!changes.length && i.published === i.wasPublished) return
    const { supabaseAdmin } = await import('@/lib/supabase-admin'), { logAuditEvent } = await import('@/lib/audit')
    const { error } = await logAuditEvent(supabaseAdmin, {
      businessId: i.businessId, userId: i.by?.user_id ?? null, action: 'team.roster_changed', resourceType: 'pos_rosters', resourceId: i.rosterId,
      metadata: { week_start: i.week, by_name: i.by?.name ?? 'Name not recorded', published: i.published, was_published: i.wasPublished, changes: changes.slice(0, KEEP), more: Math.max(0, changes.length - KEEP) },
    })
    if (error) console.error('[roster-history] a change was not recorded:', error)
  } catch (e) { console.error('[roster-history] a change was not recorded:', e instanceof Error ? e.message : String(e)) }
}

export async function loadHistory(businessId: string, rosterIds: string[]): Promise<HistoryEntry[]> {
  if (!rosterIds.length) return []
  const { supabaseAdmin } = await import('@/lib/supabase-admin')
  const { data, error } = await supabaseAdmin.from('audit_logs').select('created_at,metadata').eq('business_id', businessId).eq('action', 'team.roster_changed').in('resource_id', rosterIds).order('created_at', { ascending: false }).limit(60)
  if (error) throw new Error('audit_logs read failed: ' + error.message)
  return ((data ?? []) as Array<{ created_at: string; metadata: unknown }>).map(r => {
    const m = (r.metadata ?? {}) as Record<string, unknown>, published = m.published === true, was = m.was_published === true
    const head: Change[] = published !== was ? [{ staff: '', day: '', what: published ? 'Published the week' : 'Turned the week back into a draft' }] : published && was && !(Array.isArray(m.changes) && m.changes.length) ? [{ staff: '', day: '', what: 'Published it again' }] : []
    return { at: r.created_at, by: String(m.by_name ?? 'Name not recorded'), published, changes: [...head, ...(Array.isArray(m.changes) ? m.changes as Change[] : [])], more: Number(m.more) || 0 }
  })
}
