/**
 * TEAM-1 — the reads and writes behind swaps, offers, claims and "fill the gap". Server only, service client: every caller
 * passes a business and (for staff) a person it has already proved. Each write says what it expects to find, so two taps or
 * two people cannot both win.
 */
import { keepsOff } from './work-papers'
import type { WeekShift } from './week-hours'
import { effectiveRules } from './award-rules'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { hydrateShiftCosts, loadAwardContext, summariseRoster, type ShiftEntry } from './roster'
import { editWeek, saveWeek, readWeek } from './roster-store'
import { loadAbsences, loadTeamDays, type LeaveSpan, type OpenShift, type TeamDays } from './rostered'
import { mondayOf, venueToday } from './schedule-week'
import { whyNotFree, type FreeCheck } from './who-is-free'
import { parseRequest, type RequestDetail, type RequestRow, type ShiftRef, type ShiftRequest } from './shift-requests'
import { currentDocs, loadStaffDocs } from './staff-docs'
import { mustDo } from './must-do'
import { loadTeamRules } from './team-rules'
import { shiftInstant } from './roster-shape'

export type Done<T = object> = ({ ok: true } & T) | { ok: false; error: string; status: number }
const no = (error: string, status = 409): { ok: false; error: string; status: number } => ({ ok: false, error, status })
const COLS = 'id,requester_id,target_id,shift_date,status,notes,created_at'
const AHEAD = 28

export async function loadRequests(businessId: string, from: string): Promise<ShiftRequest[]> {
  const { data, error } = await supabaseAdmin.from('shift_swaps').select(COLS).eq('business_id', businessId).gte('shift_date', from).order('created_at', { ascending: false }).limit(200)
  if (error) throw new Error('shift_swaps read failed: ' + error.message)
  return ((data ?? []) as RequestRow[]).map(parseRequest).filter((r): r is ShiftRequest => r !== null)
}

/** The strictest rest between shifts among the awards that may cover the business; null when none states one (the flat rule then stands). */
export async function awardRestHours(businessId: string): Promise<number | null> {
  return effectiveRules((await loadAwardContext(businessId)).awards).rest_hours
}
/** The stops the owner switched on (Staff, Roster rules), for swaps, offers, open shifts and cover. Nothing extra is read while they are off. */
async function ownerStops(businessId: string, from: string, to: string, tz: string): Promise<{ lapsed?: Map<string, string>; untrained?: Map<string, string[]>; week?: TeamDays['shifts'] }> {
  const r = await loadTeamRules(businessId), out: { lapsed?: Map<string, string>; untrained?: Map<string, string[]>; week?: TeamDays['shifts'] } = {}
  if (r.block_lapsed) {
    out.lapsed = new Map()
    for (const d of currentDocs(await loadStaffDocs(businessId))) if (d.expiry && keepsOff(d) && d.expiry < (out.lapsed.get(d.staff_id) ?? '9999')) out.lapsed.set(d.staff_id, d.expiry)
  }
  if (r.block_training) out.untrained = await mustDo(businessId)
  // Hours are counted Monday to Sunday, so the whole of each week in view is needed, not only the days asked for.
  if (r.block_over_38) out.week = (await loadTeamDays(businessId, addDaysYmd(mondayOf(from), -1), addDaysYmd(mondayOf(to), 7), tz)).shifts
  return out
}
export interface TeamPicture extends FreeCheck { leave: LeaveSpan[]; days: TeamDays; timezone: string; today: string }
export async function loadPicture(businessId: string, from?: string, to?: string, now = new Date()): Promise<TeamPicture> {
  const timezone = await resolveBusinessTimezone(businessId), today = venueToday(timezone, now)
  const a = from ?? today, b = to ?? addDaysYmd(today, AHEAD)
  // A day either side, so a late finish or an early start next door counts as rest.
  // TEAM-7 — none of these needs another's answer, so all four are asked for together. They were two rounds, one after the other.
  const [days, absences, rest_hours, stops] = await Promise.all([loadTeamDays(businessId, addDaysYmd(a, -1), addDaysYmd(b, 1), timezone), loadAbsences(businessId, a, b),
    // TEAM-3 — swaps, offers and open shifts keep the award's own rest between shifts (12 hours in retail), not a flat 10.
    awardRestHours(businessId), ownerStops(businessId, a, b, timezone)])
  return { days, shifts: stops.week ?? days.shifts, leave: absences.leave, unavailable: absences.unavailable, timezone, today, rest_hours, lapsed: stops.lapsed, untrained: stops.untrained, max_week_hours: stops.week ? 38 : null }
}

export const refOf = (s: { id: string; start_time: string; end_time: string; role: string | null; break_minutes: number }): ShiftRef => ({ shift_id: s.id, break_minutes: s.break_minutes, week_start: mondayOf(s.start_time.slice(0, 10)), start: s.start_time, end: s.end_time, role: s.role })
const inFuture = (naive: string, tz: string) => shiftInstant(naive, tz).getTime() > Date.now()

export async function createRequest(businessId: string, staffId: string, ask: { kind: 'claim' | 'offer' | 'swap'; shift_id: string; target_id?: string | null; their_shift_id?: string | null; message?: string | null }): Promise<Done<{ id: string; got_it?: boolean; waiting_on?: string[] }>> {
  const pic = await loadPicture(businessId)
  const open = (await loadRequests(businessId, pic.today)).filter(r => r.status === 'pending')
  const detail: RequestDetail = { v: 1, kind: ask.kind, shift: { shift_id: '', week_start: '', start: '', end: '', role: null }, peer: 'none', message: ask.message?.trim().slice(0, 200) || null }
  let target: string | null = null
  if (ask.kind === 'claim') {
    const o = pic.days.open.find(x => x.id === ask.shift_id)
    if (!o || o.unseen || !inFuture(o.start_time, pic.timezone)) return no('That open shift has gone.', 404)
    if (open.some(r => r.detail.kind === 'claim' && r.detail.shift.shift_id === o.id && r.requester_id === staffId)) return no('You have already asked for this shift.')
    const why = whyNotFree(staffId, o.start_time, o.end_time, pic, [], o.break_minutes)
    if (why) return no(`You can't take this one: ${why}.`)
    // TEAM-2 — what the owner said this shift needs. Loaded here, not at the top: that file reads this one.
    const { loadStandings, whyNotQualified } = await import('./open-rules-store')
    const { readTeamSettings } = await import('./team-settings')
    const lacks = whyNotQualified((await readTeamSettings(businessId)).open_rules, (await loadStandings(businessId)).get(staffId), o)
    if (lacks) return no(`You can't ask for this one: ${lacks}. Talk to your manager if that is wrong.`)
    detail.shift = refOf(o)
  } else {
    const mine = pic.days.shifts.find(s => s.id === ask.shift_id && s.staff_member_id === staffId && s.published && s.source === 'roster')
    if (!mine || !inFuture(mine.start_time, pic.timezone)) return no('That shift is not on your roster any more.', 404)
    if (open.some(r => r.requester_id === staffId && r.detail.shift.shift_id === mine.id && r.detail.kind !== 'claim')) return no('You have already asked someone about this shift.')
    if (mine.locked) return no('Your manager has locked this shift. Talk to them about it.')
    if (mine.absent) return no('Your manager has already marked you off this shift.')
    detail.shift = refOf(mine)
    target = ask.target_id || null
    if (target === staffId) return no('Pick someone else.', 400)
    if (target) {
      const { data, error } = await supabaseAdmin.from('staff_members').select('id').eq('id', target).eq('business_id', businessId).eq('status', 'active').maybeSingle()
      if (error) return no(error.message, 500)
      if (!data) return no('That person is not on the team.', 404)
    }
    detail.peer = 'waiting'
    // TEAM-8 — free is not enough: they must do that job and stay inside the rules. Loaded here, not at the top: that file reads this one.
    const fit = target || ask.kind === 'swap' ? await (await import('./swap-fit')).loadSwapFit(businessId, detail.shift.week_start) : null, first = (x: string) => fit?.people.find(p => p.id === x)?.first ?? 'They'
    if (fit && target && ask.kind === 'offer') { if (fit.why(target, detail.shift)) return no(`${first(target)} can't take this one. Pick someone from the list.`) }   // not why: that they are on leave is theirs to say
    if (ask.kind === 'swap') {
      const theirs = pic.days.shifts.find(s => s.id === ask.their_shift_id && s.published && s.source === 'roster' && s.staff_member_id !== staffId)
      if (!theirs || !inFuture(theirs.start_time, pic.timezone)) return no('Pick one of their coming shifts to swap with.', 400)
      if (mondayOf(theirs.start_time.slice(0, 10)) !== detail.shift.week_start) return no('Swaps have to be inside the same week.', 400)
      target = theirs.staff_member_id
      detail.theirs = refOf(theirs)
      const why = fit!.why(staffId, detail.theirs, [mine.id])
      if (why) return no(`You can't take their shift: ${why}.`)
      if (fit!.why(target, detail.shift, [theirs.id])) return no(`${first(target)} can't take yours. Pick someone from the list.`)
    }
  }
  const { data, error } = await supabaseAdmin.from('shift_swaps').insert({ business_id: businessId, requester_id: staffId, target_id: target, shift_date: detail.shift.start.slice(0, 10), status: 'pending', notes: JSON.stringify(detail) }).select('id').single()
  if (error) return no(error.message, 500)
  const id = String((data as { id: string }).id)
  if (ask.kind !== 'claim') return { ok: true, id }
  // TEAM-2 — "first who fits gets it": only when the owner chose that for this shift and nothing about it needs a person to look.
  const { whyOwnerDecides } = await import('./open-rules-store')
  const why = await whyOwnerDecides(businessId, staffId, detail.shift).catch((e: unknown) => { console.error('[shift-requests] could not check who fits:', (e as Error).message); return ['your manager picks who gets this one'] })
  if (why) return { ok: true, id, waiting_on: why }
  const won = await decideRequest(businessId, id, true)
  return won.ok ? { ok: true, id, got_it: true } : { ok: true, id, waiting_on: [won.error] }
}

/** A colleague says yes or no, or the asker takes it back. */
export async function answerRequest(businessId: string, staffId: string, id: string, answer: 'yes' | 'no' | 'withdraw'): Promise<Done<{ went_through?: boolean }>> {
  const { data, error } = await supabaseAdmin.from('shift_swaps').select(COLS).eq('id', id).eq('business_id', businessId).maybeSingle()
  if (error) return no(error.message, 500)
  const row = data as RequestRow | null, r = row && parseRequest(row)
  if (!row || !r) return no('That request is no longer there.', 404)
  if (r.status !== 'pending') return no('That has already been decided.')
  const set: Record<string, unknown> = {}, d: RequestDetail = { ...r.detail }
  if (answer === 'withdraw') {
    if (r.requester_id !== staffId) return no('Only the person who asked can take it back.', 403)
    d.closed = 'withdrawn'; d.closed_at = new Date().toISOString(); set.status = 'declined'
  } else {
    if (d.kind === 'claim' || r.requester_id === staffId) return no('That is for someone else to answer.', 403)
    if (r.target_id && r.target_id !== staffId) return no('That was offered to someone else.', 403)
    if (d.peer !== 'waiting') return no('That has already been answered.')
    if (answer === 'yes') {
      const fit = await (await import('./swap-fit')).loadSwapFit(businessId, d.shift.week_start)
      const why = fit.why(staffId, d.shift, d.theirs ? [d.theirs.shift_id] : [])
      if (why) return no(`You can't take this one: ${why}.`)
      if (d.theirs && r.requester_id && fit.why(r.requester_id, d.theirs, [d.shift.shift_id])) return no(`${fit.people.find(p => p.id === r.requester_id)?.first ?? 'They'} can't take your shift any more, so this swap is off.`)
      d.peer = 'yes'; set.target_id = staffId
    } else if (r.target_id) { d.peer = 'no'; d.closed = 'peer_no'; d.closed_at = new Date().toISOString(); set.status = 'declined' } else return { ok: true } // "not me" to an offer made to everyone leaves it open for the others
  }
  // The row must still say what was read: two people saying yes at once cannot both win.
  const { data: saved, error: e } = await supabaseAdmin.from('shift_swaps').update({ ...set, notes: JSON.stringify(d) }).eq('id', id).eq('business_id', businessId).eq('status', 'pending').eq('notes', row.notes ?? '').select('id')
  if (e) return no(e.message, 500)
  if (!saved?.length) return no('Someone else answered first. Refresh to see it.')
  if (answer !== 'yes') return { ok: true }
  // TEAM-3 — the owner's standing rule, off until they switch it on. Loaded here, not at the top: that file reads this one.
  const { settleSwap } = await import('./swap-auto')
  const done = await settleSwap(businessId, id).catch((err: unknown) => { console.error('[shift-requests] the swap rule could not run:', (err as Error).message); return false })
  return done ? { ok: true, went_through: true } : { ok: true }
}

export async function person(businessId: string, id: string): Promise<{ id: string; name: string; color: string; position: string | null } | null> {
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name,color,position').eq('id', id).eq('business_id', businessId).eq('status', 'active').maybeSingle()
  if (error) throw new Error('staff_members read failed: ' + error.message)
  if (!data) return null
  const m = data as { id: string; first_name: string; last_name: string; color: string | null; position: string | null }
  return { id: m.id, name: `${m.first_name} ${m.last_name}`.trim(), color: m.color ?? '#2D5240', position: m.position }
}
const FRESH = { answered_at: null, declined_at: null, decline_reason: null, absent: null, locked: false, moved_from: null, told: null } as const
/** TEAM-5 — the name on the week's history for a swap, a claimed shift or cover, however it was approved. */
const COVER = { user_id: null, name: 'Swap or cover' }
export const totalsFor = (tz: string) => (s: ShiftEntry[]) => { const t = summariseRoster(s, { timezone: tz }); return { total_hours: t.total_hours, total_cost_cents: t.total_cost_cents } }
/** `week` = the rest of the week it is in, so overtime past the week's hours is in its cost. */
export const reprice = async (businessId: string, s: ShiftEntry, week: WeekShift[]) => (await hydrateShiftCosts([s], businessId, supabaseAdmin, week))[0]

/** Put someone on a rostered shift. `agreed` = they asked for it themselves, so it does not need confirming again. */
export async function reassignShift(businessId: string, weekStart: string, shiftId: string, toStaffId: string, opts: { from?: string; agreed: boolean; force?: boolean }): Promise<Done<{ published: boolean; name: string }>> {
  const to = await person(businessId, toStaffId)
  if (!to) return no('That person is not on the active team.', 404)
  const end = addDaysYmd(mondayOf(weekStart), 6)
  const pic = await loadPicture(businessId, mondayOf(weekStart), end)
  const at = new Date().toISOString()
  const r = await editWeek(supabaseAdmin, businessId, weekStart, pic.timezone, shiftId, async shifts => {
    const s = shifts.find(x => x.id === shiftId)
    if (!s || (opts.from && s.staff_member_id !== opts.from)) return { error: 'That shift has changed since this was asked.' }
    const why = whyNotFree(to.id, s.start_time, s.end_time, pic, [shiftId], s.break_minutes)
    if (why) return { error: `${to.name} ${why.startsWith('on ') || why.startsWith('already') ? 'is ' : ''}${why}.` }
    const moved = await reprice(businessId, { ...s, ...FRESH, staff_member_id: to.id, staff_name: to.name, staff_color: to.color, confirmed_by_staff: opts.agreed, answered_at: opts.agreed ? at : null }, shifts)
    return shifts.map(x => (x === s ? moved : x))
  }, totalsFor(pic.timezone), COVER)
  return r.ok ? { ok: true, published: r.published, name: to.name } : r
}

async function exchange(businessId: string, r: ShiftRequest): Promise<Done<{ published: boolean }>> {
  const a = await person(businessId, String(r.requester_id)), b = await person(businessId, String(r.target_id)), theirs = r.detail.theirs!
  if (!a || !b) return no('One of them is no longer on the active team.', 404)
  const pic = await loadPicture(businessId, r.detail.shift.week_start, addDaysYmd(r.detail.shift.week_start, 6)), at = new Date().toISOString(), both = [r.detail.shift.shift_id, theirs.shift_id]
  const res = await editWeek(supabaseAdmin, businessId, r.detail.shift.week_start, pic.timezone, r.detail.shift.shift_id, async shifts => {
    const mine = shifts.find(s => s.id === r.detail.shift.shift_id && s.staff_member_id === a.id && s.start_time === r.detail.shift.start)
    const other = shifts.find(s => s.id === theirs.shift_id && s.staff_member_id === b.id && s.start_time === theirs.start)
    if (!mine || !other) return { error: 'One of these shifts has changed since they agreed. Ask them to swap again.' }
    const why = whyNotFree(a.id, other.start_time, other.end_time, pic, both, other.break_minutes) ?? whyNotFree(b.id, mine.start_time, mine.end_time, pic, both, mine.break_minutes)
    if (why) return { error: `This swap no longer works: one of them ${why}.` }
    const [x, y] = await Promise.all([
      reprice(businessId, { ...mine, ...FRESH, staff_member_id: b.id, staff_name: b.name, staff_color: b.color, confirmed_by_staff: true, answered_at: at }, shifts.filter(s => s !== other)),
      reprice(businessId, { ...other, ...FRESH, staff_member_id: a.id, staff_name: a.name, staff_color: a.color, confirmed_by_staff: true, answered_at: at }, shifts.filter(s => s !== mine)),
    ])
    return shifts.map(s => (s === mine ? x : s === other ? y : s))
  }, totalsFor(pic.timezone), COVER)
  return res.ok ? { ok: true, published: res.published } : res
}

/** Open shift → a real one on that week's roster. The open row is taken first, so it can only be filled once. */
export async function fillOpenShift(businessId: string, openId: string, staffId: string, agreed: boolean): Promise<Done<{ published: boolean; name: string }>> {
  const { data, error } = await supabaseAdmin.from('staff_shifts').select('id,start_time').eq('id', openId).eq('business_id', businessId).eq('status', 'open').maybeSingle()
  if (error) return no(error.message, 500)
  if (!data) return no('That open shift has already been filled or removed.', 404)
  const tz = await resolveBusinessTimezone(businessId)
  const day = venueToday(tz, new Date(String((data as { start_time: string }).start_time)))
  const pic = await loadPicture(businessId, day, day)
  const o = pic.days.open.find(x => x.id === openId), to = await person(businessId, staffId)
  if (!o) return no('That open shift has already been filled or removed.', 404)
  if (!to) return no('That person is not on the active team.', 404)
  const why = whyNotFree(to.id, o.start_time, o.end_time, pic, [], o.break_minutes)
  if (why) return no(`${to.name} ${why.startsWith('on ') || why.startsWith('already') ? 'is ' : ''}${why}.`)
  const { data: taken, error: takeErr } = await supabaseAdmin.from('staff_shifts').update({ status: 'filled', updated_at: new Date().toISOString() }).eq('id', openId).eq('business_id', businessId).eq('status', 'open').select('id')
  if (takeErr) return no(takeErr.message, 500)
  if (!taken?.length) return no('That open shift has just been filled.')
  const put = async (): Promise<Done<{ published: boolean; name: string }>> => {
    const week = await readWeek(supabaseAdmin, businessId, mondayOf(o.date), tz, o.outlet_id)   // TEAM-3 — onto the roster of the site the shift is at
    const at = new Date().toISOString()
    const shift = await reprice(businessId, {
      id: openId, staff_member_id: to.id, staff_name: to.name, staff_color: to.color, outlet_id: week.outletId, area_id: null, area_name: null, role: o.role ?? to.position,
      start_time: o.start_time, end_time: o.end_time, break_minutes: o.break_minutes, hours: 0, cost_cents: 0, notes: o.notes, ai_generated: false, confirmed_by_staff: agreed, answered_at: agreed ? at : null, status: 'scheduled',
    }, week.shifts)
    if (week.shifts.length) {
      const r = await editWeek(supabaseAdmin, businessId, mondayOf(o.date), tz, week.shifts[0].id, s => [...s, shift], totalsFor(tz), COVER)
      return r.ok ? { ok: true, published: r.published, name: to.name } : r
    }
    const t = totalsFor(tz)([shift])
    const s = await saveWeek(supabaseAdmin, { businessId, weekStart: o.date, timezone: tz, shifts: [shift], outletId: o.outlet_id, totalHours: t.total_hours, totalCostCents: t.total_cost_cents, status: 'draft', replace: true, by: COVER })
    return s.ok ? { ok: true, published: false, name: to.name } : no('error' in s ? s.error : 'The roster could not be saved.', 500)
  }
  const res = await put().catch((e: unknown) => no(e instanceof Error ? e.message : 'The roster could not be saved.', 500))
  if (!res.ok) {
    const { error: undo } = await supabaseAdmin.from('staff_shifts').update({ status: 'open' }).eq('id', openId).eq('business_id', businessId)
    if (undo) console.error('[shift-requests] the open shift could not be put back:', undo.message)
  } else {
    // TEAM-2 — everyone else who asked is told it has gone, instead of waiting on a shift that is no longer there.
    const others = (await loadRequests(businessId, day).catch(() => [])).filter(r => r.status === 'pending' && r.detail.kind === 'claim' && r.detail.shift.shift_id === openId && r.requester_id !== staffId)
    for (const r of others) {
      const { error: shut } = await supabaseAdmin.from('shift_swaps').update({ status: 'declined', notes: JSON.stringify({ ...r.detail, closed: 'filled', closed_at: new Date().toISOString() }) }).eq('id', r.id).eq('business_id', businessId).eq('status', 'pending')
      if (shut) console.error('[shift-requests] a claim on a filled shift was not closed:', shut.message)
    }
  }
  return res
}

/** The owner's yes or no. Approving moves the roster; if that fails the request goes back to waiting. */
export async function decideRequest(businessId: string, id: string, approve: boolean): Promise<Done<{ published?: boolean }>> {
  const { data, error } = await supabaseAdmin.from('shift_swaps').select(COLS).eq('id', id).eq('business_id', businessId).maybeSingle()
  if (error) return no(error.message, 500)
  const row = data as RequestRow | null, r = row && parseRequest(row)
  if (!row || !r) return no('That request is no longer there.', 404)
  if (r.status !== 'pending') return no('That has already been decided.')
  if (approve && r.detail.peer === 'waiting') return no('Their colleague has not said yes yet.')
  const notes = JSON.stringify({ ...r.detail, closed: approve ? 'approved' : 'declined', closed_at: new Date().toISOString() })
  const { data: won, error: e } = await supabaseAdmin.from('shift_swaps').update({ status: approve ? 'approved' : 'declined', notes }).eq('id', id).eq('business_id', businessId).eq('status', 'pending').eq('notes', row.notes ?? '').select('id')
  if (e) return no(e.message, 500)
  if (!won?.length) return no('That has just changed. Refresh to see it.')
  if (!approve) return { ok: true }
  const d = r.detail
  const move = d.kind === 'claim' ? fillOpenShift(businessId, d.shift.shift_id, String(r.requester_id), true)
    : d.kind === 'swap' ? exchange(businessId, r)
      : reassignShift(businessId, d.shift.week_start, d.shift.shift_id, String(r.target_id), { from: String(r.requester_id), agreed: true })
  const res = await move.catch((err: unknown) => no(err instanceof Error ? err.message : 'The roster could not be changed.', 500))
  if (!res.ok) {
    const { error: back } = await supabaseAdmin.from('shift_swaps').update({ status: 'pending', notes: row.notes }).eq('id', id).eq('business_id', businessId)
    if (back) console.error('[shift-requests] could not put the request back to waiting:', back.message)
    return res
  }
  return { ok: true, published: res.published }
}

export async function openShiftRows(businessId: string, rows: Array<{ date: string; start: string; end: string; break_minutes: number; role: string | null; notes: string | null; outlet_id?: string | null }>): Promise<Done<{ ids: string[] }>> {
  const tz = await resolveBusinessTimezone(businessId)
  const { data, error } = await supabaseAdmin.from('staff_shifts').insert(rows.map(r => ({
    business_id: businessId, staff_member_id: null, staff_name: null, shift_date: r.date,
    start_time: shiftInstant(`${r.date}T${r.start}`, tz).toISOString(), end_time: shiftInstant(`${r.end <= r.start ? addDaysYmd(r.date, 1) : r.date}T${r.end}`, tz).toISOString(),
    role: r.role, status: 'open', notes: r.notes, ...(r.outlet_id ? { outlet_id: r.outlet_id } : {}), break_minutes: r.break_minutes, ai_generated: false,
  }))).select('id')
  if (error) return no(error.message, 500)
  return { ok: true, ids: ((data ?? []) as Array<{ id: string }>).map(x => x.id) }
}
export type { OpenShift }
