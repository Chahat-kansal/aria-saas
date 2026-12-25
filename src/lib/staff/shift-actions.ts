/**
 * TEAM-5 — the owner's taps that have to land on the saved roster, not only on the screen: marking someone absent, time off, copies onto later
 * weeks, and an open shift for the gap. Nobody is messaged from here; staff see it in their app the way they see any roster change. Server only.
 */
import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { accrualPerson, dayHoursOf, type PersonRow } from './leave-accrual-load'
import { usableShifts } from './roster-shape'
import type { Author } from './roster-history'
import { changeDraft, editWeek } from './roster-store'
import { mondayOf } from './schedule-week'
import { loadPicture, openShiftRows, person, reprice, totalsFor, type Done } from './shift-requests-store'
import type { ShiftEntry } from './roster'
import { applyTimeOff, daysOff, gapsOf, goodWindow, offDuring, partNote, type Window } from './time-off'
import { whyNotFree } from './who-is-free'

const no = (error: string, status = 409): { ok: false; error: string; status: number } => ({ ok: false, error, status })

export interface GapRow { date: string; start: string; end: string; break_minutes: number; role: string | null; outlet_id: string | null }
const gapOf = (s: ShiftEntry): GapRow => ({ date: s.start_time.slice(0, 10), start: s.start_time.slice(11, 16), end: s.end_time.slice(11, 16), break_minutes: Number(s.break_minutes) || 0, role: s.role ?? null, outlet_id: s.outlet_id ?? null })
/** How many open shifts were made. The absence is already saved, so a failure here is logged and said, never hidden. */
async function openFor(businessId: string, gaps: GapRow[]): Promise<number> {
  if (!gaps.length) return 0
  const made = await openShiftRows(businessId, gaps.map(g => ({ ...g, notes: null })))
  if (!made.ok) { console.error('[shift-actions] the open shift was not made:', made.error); return -1 }
  return made.ids.length
}

/** Mark someone absent from a saved shift, or undo it. The shift stays, standing empty, until it is covered or taken off. */
export async function setAbsent(businessId: string, weekStart: string, shiftId: string, staffId: string, reason: string | null, by: Author, makeOpen = false): Promise<Done<{ published: boolean; open: number }>> {
  const tz = (await loadPicture(businessId)).timezone, at = new Date().toISOString(), why = reason?.trim().slice(0, 120) || null
  let was: ShiftEntry | null = null
  const r = await editWeek(supabaseAdmin, businessId, mondayOf(weekStart), tz, shiftId, shifts => {
    const mine = shifts.find(s => s.id === shiftId)!
    // The person is checked on the saved shift, never taken from the browser: a manager may not mark themselves.
    if (mine.staff_member_id !== staffId) return { error: 'That shift belongs to someone else now. Reload the roster.' }
    if (!!mine.absent === !!why) return { error: why ? 'They are already marked absent.' : 'They are not marked absent.' }
    was = mine
    return shifts.map(s => s.id !== shiftId ? s : why
    ? { ...s, absent: { reason: why, at, by: by.name }, declined_at: at, decline_reason: why, confirmed_by_staff: false }
    : { ...s, absent: null, declined_at: null, decline_reason: null })
  }, totalsFor(tz), by)
  if (!r.ok) return no(r.status === 404 ? 'That shift is not on the week that is saved. If you added it since you published, publish first.' : r.error, r.status)
  return { ok: true, published: r.published, open: why && makeOpen && was ? await openFor(businessId, [gapOf(was)]) : 0 }
}

export interface OffAsk { staff_id: string; from: string; to: string; leave_type: string; part: Window | null; note: string | null; /** Days off their balance. null = work it out. */ days: number | null; /** Make an open shift for each gap. */ open?: boolean }
export interface OffDone { id: string; days: number | null; empty: number; changed: number; /** Shifts it could not reach, in words. */ missed: string[]; /** Open shifts made; -1 = they could not be made. */ open: number }
export async function addTimeOff(businessId: string, ask: OffAsk, by: Author): Promise<Done<OffDone>> {
  if (ask.to < ask.from) return no('The last day has to be on or after the first day.', 400)
  if (ask.part && (!goodWindow(ask.part) || ask.from !== ask.to)) return no('Part of a day needs one day, and a finish after the start.', 400)
  if (Date.parse(ask.to) - Date.parse(ask.from) > 366 * 86_400_000) return no('That is more than a year.', 400)
  if (ask.days !== null && !(ask.days > 0 && ask.days <= 366)) return no('Days off have to be more than 0.', 400)
  const who = await person(businessId, ask.staff_id)
  if (!who) return no('That person is not on the active team.', 404)
  const pic = await loadPicture(businessId, ask.from, ask.to)
  const start = `${ask.from}T${ask.part?.from ?? '00:00'}`, end = `${ask.to}T${ask.part?.to ?? '23:59'}`
  const had = pic.leave.find(l => l.staff_id === who.id && offDuring(l, start, end))
  if (had) return no(had.status === 'approved' ? `${who.name} already has time off then.` : `${who.name} has already asked for time off then. Approve that request instead.`)
  const { data: m, error: mErr } = await supabaseAdmin.from('staff_members').select('employment_type,custom_fields').eq('id', who.id).eq('business_id', businessId).maybeSingle()
  if (mErr) return no(mErr.message, 500)
  const mine = pic.days.shifts.filter(s => s.source === 'roster' && s.staff_member_id === who.id && !s.absent && offDuring({ start_date: ask.from, end_date: ask.to, part: ask.part }, s.start_time, s.end_time))
  const days = ask.days ?? daysOff(mine, who.id, ask.from, ask.to, ask.part, m ? dayHoursOf(accrualPerson(m as unknown as PersonRow)) : null)
  const at = new Date().toISOString()
  const { data, error } = await supabaseAdmin.from('staff_leave').insert({ business_id: businessId, staff_id: who.id, staff_name: who.name, leave_type: ask.leave_type, start_date: ask.from, end_date: ask.to, days_taken: days, status: 'approved', approved_at: at, approved_by: by.user_id, notes: partNote(ask.part, ask.note) }).select('id').single()
  if (error) return no(error.message, 500)
  const id = String((data as { id: string }).id), out: OffDone = { id, days, empty: 0, changed: 0, missed: [], open: 0 }, gaps: GapRow[] = [], done = new Set<string>()
  // One edit for each saved week the time off lands on. The leave is already recorded, so a week that cannot be changed is named, not hidden.
  for (const s of mine) {
    if (done.has(s.id)) continue
    let empty = 0, changed = 0, seen: string[] = [], lost: GapRow[] = []
    const r = await editWeek(supabaseAdmin, businessId, s.week_start, pic.timezone, s.id, async (shifts, published) => {
      const x = applyTimeOff(shifts, { staff_id: who.id, from: ask.from, to: ask.to, part: ask.part, leave_id: id, at, by: by.name }, published, randomUUID)
      empty = x.empty.length; changed = x.changed.length ? new Set(x.changed.map(c => c.start_time.slice(0, 10))).size : 0; seen = shifts.map(k => k.id); lost = gapsOf(shifts, { staff_id: who.id, from: ask.from, to: ask.to, part: ask.part })
      const priced = new Map((await Promise.all(x.changed.map(c => reprice(businessId, c)))).map(c => [c.id, c]))
      return x.shifts.map(k => priced.get(k.id) ?? k)
    }, totalsFor(pic.timezone), by)
    if (r.ok) { out.empty += empty; out.changed += changed; gaps.push(...lost); seen.forEach(k => done.add(k)) } else out.missed.push(`${s.start_time.slice(0, 10)}: ${r.error}`)
  }
  if (ask.open) out.open = await openFor(businessId, gaps.filter(g => g.date >= pic.today))
  return { ok: true, ...out }
}

export interface AddReport { added: Array<{ day: string }>; skipped: Array<{ day: string; why: string }> }
/** Put copies straight onto later weeks' drafts. A published week, a clash, leave and a short rest are named and skipped. */
export async function addToDrafts(businessId: string, raw: unknown[], site: string | null, by: Author): Promise<AddReport> {
  const out: AddReport = { added: [], skipped: [] }, first = await loadPicture(businessId), tz = first.timezone
  const all = usableShifts(raw, tz).shifts.filter(s => s.start_time.slice(0, 10) > first.today).slice(0, 60)
  for (const week of [...new Set(all.map(s => mondayOf(s.start_time.slice(0, 10))))].sort()) {
    const pic = await loadPicture(businessId, week, addDaysYmd(week, 6)), put: typeof all = []
    for (const s of all.filter(x => mondayOf(x.start_time.slice(0, 10)) === week)) {
      const day = s.start_time.slice(0, 10), who = await person(businessId, s.staff_member_id)
      const why = !who ? 'that person is not on the active team' : whyNotFree(s.staff_member_id, s.start_time, s.end_time, { ...pic, shifts: [...pic.days.shifts, ...put] }, [], s.break_minutes)
      if (why || !who) { out.skipped.push({ day, why: why ?? '' }); continue }
      put.push(await reprice(businessId, { ...s, id: randomUUID(), staff_name: who.name, staff_color: who.color, outlet_id: site, confirmed_by_staff: false, answered_at: null, declined_at: null, decline_reason: null, absent: null, locked: false, told: null, moved_from: null, pattern: null, status: 'scheduled' }))
    }
    if (!put.length) continue
    const r = await changeDraft(supabaseAdmin, businessId, week, tz, site, s => [...s, ...put], totalsFor(tz), by)
    if (r.ok) out.added.push(...put.map(p => ({ day: p.start_time.slice(0, 10) }))); else out.skipped.push(...put.map(p => ({ day: p.start_time.slice(0, 10), why: r.published ? 'that week is already published' : r.error })))
  }
  return out
}

