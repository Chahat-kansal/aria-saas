/**
 * M90 — take back a saved roster draft within the hour. Only the shifts that save changed are kept, and only those are put back; everything else
 * on the week stays as it is now. A shift changed again since refuses it. A week staff have been told about is never undone here: publishing says
 * so first, and taking it back is its own button.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { withPending, savePending } from './roster-pending'
import { rosterChanges, type Author } from './roster-history'
import type { ShiftEntry } from './roster'

export interface ShiftChange { was: ShiftEntry | null; now: ShiftEntry | null }
export interface RosterUndo { week: string; outlet_id: string | null; /** The week was published and this save waited beside it. */ waiting: boolean; shifts: ShiftChange[] }
const moved = (a: ShiftEntry, b: ShiftEntry) => withPending([], { base: [a], shifts: [b] }).length > 0

export function shiftChanges(before: ShiftEntry[], after: ShiftEntry[]): ShiftChange[] {
  const was = new Map(before.map(s => [s.id, s])), now = new Map(after.map(s => [s.id, s]))
  return [...new Set([...was.keys(), ...now.keys()])].flatMap(id => { const b = was.get(id) ?? null, a = now.get(id) ?? null; return b && a && !moved(b, a) ? [] : [{ was: b, now: a }] })
}
/** The week with those shifts put back, or why not. */
export function takeBackShifts(current: ShiftEntry[], changes: ShiftChange[]): { shifts: ShiftEntry[] } | { error: string } {
  const live = new Map(current.map(s => [s.id, s]))
  for (const c of changes) {
    const s = live.get((c.now ?? c.was)!.id), who = (c.now ?? c.was)!.staff_name || 'A shift'
    if (c.now ? !s || moved(s, c.now) : !!s) return { error: `Not undone: ${who}'s shift was changed again after this. Nothing was changed.` }
    if (c.was) live.set(c.was.id, c.was); else live.delete(c.now!.id)
  }
  return { shifts: [...live.values()] }
}

export async function keepRosterUndo(i: { businessId: string; by: Author; week: string; outletId: string | null; waiting: boolean; before: ShiftEntry[]; after: ShiftEntry[] }): Promise<{ undo_id?: string; undo_what?: string }> {
  const shifts = shiftChanges(i.before, i.after)
  if (!shifts.length) return {}
  const { writeDown } = await import('@/lib/undo/store'), lines = rosterChanges(i.before, i.after).map(c => `${c.staff}, ${c.day.slice(8, 10)}/${c.day.slice(5, 7)}: ${c.what}`)
  const roster: RosterUndo = { week: i.week, outlet_id: i.outletId, waiting: i.waiting, shifts }
  return writeDown({ businessId: i.businessId, userId: i.by.user_id, what: 'roster_saved', entity: 'pos_rosters', ids: shifts.map(c => (c.now ?? c.was)!.id), beforeState: { roster }, changes: lines.length > 12 ? [...lines.slice(0, 12), `and ${lines.length - 12} more`] : lines.length ? lines : ['Shifts changed'] })
}

export async function undoRoster(db: SupabaseClient, businessId: string, u: RosterUndo, by: Author): Promise<{ ok: boolean; count: number; error?: string }> {
  const [{ readWorkingWeek, saveWeek }, { summariseRoster }, { resolveBusinessTimezone }] = await Promise.all([import('./roster-store'), import('./roster'), import('@/lib/aria/business-timezone')])
  const timezone = await resolveBusinessTimezone(businessId), now = await readWorkingWeek(db, businessId, u.week, timezone, u.outlet_id)
  if (now.published !== u.waiting) return { ok: false, count: 0, error: now.published ? 'Not undone: this week has been published since, so your staff have been told.' : 'Not undone: this week is no longer published. Nothing was changed.' }
  if (u.waiting && !now.waiting) return { ok: false, count: 0, error: 'Not undone: these changes have been published or dropped since. Nothing was changed.' }
  const next = takeBackShifts(now.shifts, u.shifts)
  if ('error' in next) return { ok: false, count: 0, error: next.error }
  const sums = (s: ShiftEntry[]) => { const t = summariseRoster(s, { timezone }); return { total_hours: t.total_hours, total_cost_cents: t.total_cost_cents } }, t = sums(next.shifts)
  const r = await saveWeek(db, { businessId, weekStart: u.week, timezone, shifts: next.shifts, totalHours: t.total_hours, totalCostCents: t.total_cost_cents, status: 'draft', outletId: u.outlet_id, replace: true, by, guarded: true, base: now.shifts, strict: true, totals: sums, isUndo: true })
  if (!r.ok) return { ok: false, count: 0, error: 'Not undone: ' + ('error' in r && r.error ? r.error : 'the roster was changed again after this.') }
  // Back to exactly what staff see: then nothing is waiting any more.
  if (u.waiting && now.row) { const { readWeek } = await import('./roster-store'), seen = await readWeek(db, businessId, u.week, timezone, u.outlet_id); if (!shiftChanges(seen.shifts, next.shifts).length) await savePending(businessId, u.outlet_id, u.week, null) }
  return { ok: true, count: u.shifts.length }
}
