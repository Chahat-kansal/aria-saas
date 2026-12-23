/**
 * TEAM-2 — reusable job lists (open, close, clean). The owner writes one once; it lands by itself on the right person's shift every day:
 * an opening list on the first to start, a closing list on the last to finish, a daily list on everyone. No one copies jobs into rosters.
 *
 * A list is worked out when a shift is read. A tick is saved on that shift, beside the jobs typed for it, so there is one record of what
 * was done, and changing a list later does not rewrite a day that has gone. Pure and client-safe.
 */
import type { ShiftEntry, ShiftTask } from './roster'

export type ListWhen = 'open' | 'close' | 'every'
export interface JobList { id: string; name: string; when: ListWhen; items: Array<{ id: string; title: string }> }
export const MOST_LISTS = 8, MOST_ITEMS = 25
export const WHEN_WORDS: Record<ListWhen, string> = { open: 'The first person to start', close: 'The last person to finish', every: 'Everyone, every shift' }

export function normaliseLists(raw: unknown): JobList[] {
  return (Array.isArray(raw) ? raw : []).filter((l): l is JobList => !!l && typeof l === 'object' && typeof (l as JobList).id === 'string' && Array.isArray((l as JobList).items)).slice(0, MOST_LISTS).map(l => ({
    id: l.id.slice(0, 40), name: String(l.name ?? '').trim().slice(0, 40) || 'Jobs', when: (['open', 'close', 'every'] as const).find(w => w === l.when) ?? 'every',
    items: l.items.filter(i => i && typeof i.id === 'string' && String(i.title ?? '').trim()).slice(0, MOST_ITEMS).map(i => ({ id: i.id.slice(0, 40), title: String(i.title).trim().slice(0, 120) })),
  }))
}

type DayShift = Pick<ShiftEntry, 'id' | 'staff_member_id' | 'start_time' | 'end_time' | 'declined_at' | 'tasks'>
/** Whose list it is. A person who said they can't come does not hold it, unless nobody else is on. */
function holder(when: ListWhen, day: DayShift[]): string | null {
  const on = day.some(s => !s.declined_at) ? day.filter(s => !s.declined_at) : day
  const sorted = [...on].sort((a, b) => (when === 'open' ? a.start_time.localeCompare(b.start_time) : b.end_time.localeCompare(a.end_time)) || a.id.localeCompare(b.id))
  return sorted[0]?.id ?? null
}
/** The jobs on one shift: the ones typed for it, then its lists'. `day` = every published shift at the venue that starts that day. */
export function jobsOn(shift: DayShift, day: DayShift[], lists: JobList[]): ShiftTask[] {
  const own = shift.tasks ?? [], have = new Set(own.map(t => t.id))
  return [...own, ...lists.filter(l => l.when === 'every' || holder(l.when, day) === shift.id).flatMap(l => l.items.filter(i => !have.has(i.id)).map(i => ({ id: i.id, title: i.title, done_at: null, list: l.id })))]
}

export interface ListDay { list_id: string; name: string; who: string; done: number; of: number; left: string[] }
/** One day's lists, for the owner. */
export function dayProgress(day: Array<DayShift & { staff_name: string }>, lists: JobList[]): ListDay[] {
  return lists.filter(l => l.items.length).flatMap(l => day.filter(s => l.when === 'every' || holder(l.when, day) === s.id).map(s => {
    const ticked = new Set((s.tasks ?? []).filter(t => t.done_at).map(t => t.id)), left = l.items.filter(i => !ticked.has(i.id))
    return { list_id: l.id, name: l.name, who: s.staff_name, done: l.items.length - left.length, of: l.items.length, left: left.map(i => i.title) }
  }))
}
