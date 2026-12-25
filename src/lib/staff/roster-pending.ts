/**
 * TEAM-5 — changes to a published week that staff have not been shown yet.
 *
 * There is one row a week in pos_rosters and staff read it. "Save draft" used to turn that row back into a draft, so the whole team lost sight
 * of the week. Now the row stays as staff know it and the owner's changes wait here (agent_settings, agent_type 'roster_pending', the shared
 * compare-and-swap writer; no new table) until they publish or drop them.
 *
 * While they wait, the published week can still move: a swap goes through, cover is found. So the copy remembers the week it was made from, and
 * is put back together shift by shift: what the owner changed is theirs, everything else is whatever staff see now.
 */
import type { ShiftEntry } from './roster'
import { usableShifts } from './roster-shape'

export interface PendingWeek { base: ShiftEntry[]; shifts: ShiftEntry[]; at: string; by: string }
interface Doc { weeks: Record<string, PendingWeek> }
const keyOf = (outletId: string | null, week: string) => `${outletId ?? ''}|${week}`
const KEEP_DAYS = 35

/** The parts of a shift an owner edits. Answers, notices and prices are not theirs. */
const core = (s: ShiftEntry) => JSON.stringify([s.staff_member_id, s.start_time.slice(0, 16), s.end_time.slice(0, 16), Number(s.break_minutes) || 0, s.break_at ?? null, s.area_id ?? null, s.role ?? null, s.notes ?? null, (s.tasks ?? []).filter(t => !t.list).map(t => t.title), s.parts ?? null, !!s.locked])

export function withPending(now: ShiftEntry[], p: Pick<PendingWeek, 'base' | 'shifts'>): ShiftEntry[] {
  const was = new Map(p.base.map(s => [s.id, s])), live = new Map(now.map(s => [s.id, s])), mine = new Set(p.shifts.map(s => s.id))
  const kept = p.shifts.flatMap(s => {
    const b = was.get(s.id), n = live.get(s.id)
    if (!b || core(s) !== core(b)) return [n && 'absent' in n ? { ...s, absent: n.absent } : s]   // new, or changed by the owner; who is absent is the saved week's to say
    return n ? [n] : []                                // untouched: as staff have it now, or gone if it has gone
  })
  return [...kept, ...now.filter(n => !mine.has(n.id) && !was.has(n.id))]   // added for staff since
}

function readDoc(raw: unknown): Doc {
  const w = (raw as { weeks?: unknown } | null)?.weeks, weeks: Doc['weeks'] = {}
  for (const [k, v] of Object.entries((w && typeof w === 'object' ? w : {}) as Record<string, Partial<PendingWeek> | null>)) {
    if (v && Array.isArray(v.shifts) && Array.isArray(v.base)) weeks[k] = { base: usableShifts(v.base).shifts, shifts: usableShifts(v.shifts).shifts, at: String(v.at ?? ''), by: String(v.by ?? '') }
  }
  return { weeks }
}
const store = () => import('@/lib/inbox/store')   // loaded when needed: pure callers of this file never touch the database

export async function loadPending(businessId: string, outletId: string | null, week: string): Promise<PendingWeek | null> {
  return readDoc((await (await store()).loadDoc(businessId, 'roster_pending')).config).weeks[keyOf(outletId, week)] ?? null
}
/** null takes the waiting changes away. Weeks long over are cleared out on the way. */
export async function savePending(businessId: string, outletId: string | null, week: string, next: PendingWeek | null): Promise<void> {
  const old = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10)
  await (await store()).mutateDoc<Doc>(businessId, 'roster_pending', readDoc, doc => {
    const weeks = Object.fromEntries(Object.entries(doc.weeks).filter(([k]) => k !== keyOf(outletId, week) && k.slice(-10) >= old))
    return { doc: { weeks: next ? { ...weeks, [keyOf(outletId, week)]: next } : weeks } }
  })
}
