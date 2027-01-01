/**
 * TEAM-1 — the staff app's home in one answer: when do I work, am I on the clock, what do I do, what changed, what will I get.
 * One request, so it opens on 4G. Everything in it is this person's own, or a first name. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { loadLeaveBalances, type LeaveBalance } from './leave-balance'
import { getActiveAnnouncements, getInbox, HANDOVER } from './messages'
import { loadTeamDays } from './rostered'
import { matesOf } from './my-roster'
import { nextUp, type NextUp } from './next-up'
import { ownShifts, siteNames, type OwnShift, type PortalIdentity } from './portal'
import { shiftInstant } from './roster-shape'
import { venueMonday } from './schedule-week'
import { requestWords, shiftWords, stageOf, type ShiftRequest } from './shift-requests'
import { myAsks, openAsks, type MyAsk, type OpenAsk } from './my-asks'
import { loadSwapFit } from './swap-fit'
import { loadPicture, loadRequests } from './shift-requests-store'
import { currentDocs, DOC_TYPES, expiryState, loadStaffDocs } from './staff-docs'
import { breaksOf, clockState, openSheet } from './time-clock'
import { loadCheckedDays } from './timesheet-check-load'
import { whyNotFree } from './who-is-free'
import { inboxNew } from './inbox'
import { payFor } from './cover'
import { loadStandings, whyNotQualified } from './open-rules-store'
import { readTeamSettings } from './team-settings'
import { yearsNow, type Years, type YearsPerson } from './years'

export interface PayWeek { from: string; to: string; hours: number; pay_cents: number | null; shifts: number; waiting: number }
export interface HomeData {
  /** `id` (TEAM-2): a clock tap kept on a phone is marked with whose it is, so it is never sent under the next person's login. */
  me: { id: string; first: string; last: string; position: string; color: string; employment_type: string }
  timezone: string; today: string; now: string
  clock: { state: 'out' | 'working' | 'on_break' | 'missed_out'; since: string | null; break_since: string | null; break_minutes: number }
  shifts: OwnShift[]
  /** TEAM-8 — which of these is next, and the words for it. `shift_id` null = nothing ahead. */
  next: NextUp & { shift_id: string | null }
  with: Record<string, string[]>
  open: Array<{ id: string; start: string; end: string; role: string | null; notes: string | null; asked: boolean; /** Always null since TEAM-8: one they can't ask for is not listed. Kept for phones still on the page from before. */ lacks: string | null; auto: boolean; /** What it would pay them, before tax. null = unknown. */ adds_cents: number | null }>
  on_call: boolean
  asks: MyAsk[]
  /** TEAM-8 — the open shifts they asked for: waiting, got it, missed out. */
  open_asks: OpenAsk[]
  changed: Array<{ key: string; text: string; at: string }>
  weeks: PayWeek[]
  balances: LeaveBalance[]
  leave_waiting: number
  papers: Array<{ what: string; words: string; expired: boolean }>
  handover: Array<{ id: string; from: string; body: string; at: string }>
  /** M150 — who has been here another year, this week. Missing on a phone holding yesterday's page. */
  years?: Array<Years & { me: boolean }>
  notices: Array<{ id: string; title: string; body: string }>
  unread: number
  /** TEAM-2 — notices this person has not opened yet (roster out, leave answered, a certificate about to lapse). */
  alerts_new: number
}

const say = (s: { start: string; end: string }) => shiftWords({ shift_id: '', week_start: '', role: null, start: s.start, end: s.end })

/** Everything that moved without this person doing it, newest first. */
export function whatChanged(me: string, shifts: OwnShift[], removed: Array<{ removed_at: string; removed_shift: { id: string; staff: string; from: string; to: string } }>, requests: ShiftRequest[], name: (id: string | null) => string, today: string): HomeData['changed'] {
  const out: HomeData['changed'] = []
  const agreed = new Set(requests.filter(r => r.status === 'approved').flatMap(r => [r.detail.shift.shift_id, r.detail.theirs?.shift_id]))
  for (const s of shifts) if (s.moved_from) out.push({ key: 'm' + s.shift_id, at: s.moved_from.at, text: `Your shift moved: it was ${say(s.moved_from)}, now ${say({ start: s.start_time, end: s.end_time })}.` })
  for (const g of removed) {
    const r = g.removed_shift
    if (r.staff !== me || r.from.slice(0, 10) < today || agreed.has(r.id) || shifts.some(s => s.start_time === r.from)) continue
    out.push({ key: 'g' + r.id + g.removed_at, at: g.removed_at, text: `You are no longer on ${say({ start: r.from, end: r.to })}.` })
  }
  for (const r of requests) {
    if (!r.detail.closed_at || (r.requester_id !== me && r.target_id !== me)) continue
    if (r.detail.closed === 'approved') out.push({ key: 'r' + r.id, at: r.detail.closed_at, text: `Approved: ${requestWords(r, name)}.` })
    if (r.detail.closed === 'declined') out.push({ key: 'r' + r.id, at: r.detail.closed_at, text: `Not approved: ${requestWords(r, name)}. The roster stays as it was.` })
    if (r.detail.closed === 'peer_no' && r.requester_id === me) out.push({ key: 'r' + r.id, at: r.detail.closed_at, text: `${name(r.target_id)} can't take ${say(r.detail.shift)}. It is still yours.` })
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6)
}

export async function loadHome(id: PortalIdentity, now = new Date()): Promise<HomeData> {
  const bid = id.business_id, me = id.staff_member_id, at = now.toISOString()
  // From last Monday, so this week's earlier shifts and a missed clock-out are in view.
  const wide = await loadPicture(bid, undefined, undefined, now), { timezone: tz, today } = wide, monday = venueMonday(tz, now), last = addDaysYmd(monday, -7)
  const [sheet, checked, requests, inbox, notices, balances, docs, staffQ, leaveQ, fresh, settings, standings] = await Promise.all([
    openSheet({ business_id: bid, staff_member_id: me }), loadCheckedDays(bid, last, today, { staffId: me, now }), loadRequests(bid, addDaysYmd(today, -7)), getInbox(bid, me, 40), getActiveAnnouncements(bid),
    loadLeaveBalances(bid, me), loadStaffDocs(bid, me),
    supabaseAdmin.from('staff_members').select('id,first_name,preferred_name,start_date,end_date,status,custom_fields').eq('business_id', bid),
    supabaseAdmin.from('staff_leave').select('id').eq('business_id', bid).eq('staff_id', me).eq('status', 'pending'),
    // TEAM-8 — the inbox's own sum, so Home, the badge and the inbox never disagree. A failed count is no count, not an error on the whole home page.
    inboxNew({ business_id: bid, me, owner: false }, now).catch((e: unknown) => { console.error('[portal-home] new messages not counted:', (e as Error).message); return { chat: 0, notices: 0 } }),
    readTeamSettings(bid), loadStandings(bid),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  if (leaveQ.error) throw new Error('staff_leave read failed: ' + leaveQ.error.message)
  const firsts = new Map(((staffQ.data ?? []) as Array<{ id: string; first_name: string; preferred_name: string | null }>).map(p => [p.id, p.preferred_name || p.first_name]))
  const name = (x: string | null) => (x === me ? 'You' : (x && firsts.get(x)) || 'Someone')
  const future = (s: string) => shiftInstant(s, tz).getTime() > now.getTime()
  const shifts = ownShifts(wide.days, me, settings.job_lists, await siteNames(bid)).filter(s => future(s.end_time))
  const mates: Record<string, string[]> = {}
  for (const s of shifts.slice(0, 8)) mates[s.shift_id] = matesOf(s, wide.days.shifts, me, x => firsts.get(x))
  const live = requests.filter(r => stageOf(r) !== 'done' && future(r.detail.shift.start))
  const week = (from: string): PayWeek => {
    const to = addDaysYmd(from, 6), mine = checked.sheets.filter(s => s.date >= from && s.date <= to && s.hours !== null)
    return { from, to, hours: +mine.reduce((t, s) => t + (s.hours ?? 0), 0).toFixed(2), pay_cents: mine.some(s => s.pay_cents === null) ? null : mine.reduce((t, s) => t + (s.pay_cents ?? 0), 0), shifts: mine.length, waiting: mine.filter(s => !s.approved).length }
  }
  const free = wide.days.open.filter(o => !o.unseen && future(o.start_time) && !whyNotFree(me, o.start_time, o.end_time, wide, [], o.break_minutes) && !whyNotQualified(settings.open_rules, standings.get(me), o))
  const opens = openAsks(requests, me, now.getTime(), future)
  // An offer made to everyone is shown to those who could really take it.
  const offered = live.filter(r => !r.target_id && r.requester_id !== me && r.detail.peer === 'waiting'), fits = new Map(await Promise.all([...new Set(offered.map(r => r.detail.shift.week_start))].map(async w => [w, await loadSwapFit(bid, w)] as const)))
  const canTake = (r: ShiftRequest) => !fits.get(r.detail.shift.week_start)?.why(me, r.detail.shift)
  // A missing figure must not take the whole home page down with it.
  const adds = await payFor(bid, me, free.map(o => ({ id: o.id, start: o.start_time, end: o.end_time, break_minutes: o.break_minutes, role: o.role })))
    .catch((e: unknown) => { console.error('[portal-home] open shifts not priced:', (e as Error).message); return new Map<string, number | null>() })
  // One they are marked off is not the answer to "when do I work next".
  const coming = shifts.find(s => !s.marked_off) ?? null
  // Only with nothing ahead is it worth asking whether they have worked before: it reads eight weeks of rosters.
  const early = coming && coming.start_time.slice(0, 10) < addDaysYmd(monday, 7) ? null : await loadTeamDays(bid, addDaysYmd(monday, coming ? 0 : -56), today, tz)
  const past = (early?.shifts ?? []).filter(s => s.published && s.staff_member_id === me && !s.absent && !future(s.end_time)), worked = past.some(s => s.start_time.slice(0, 10) >= monday)
  const out = (w: string) => wide.days.publishedWeeks.has(w) || !!early?.publishedWeeks.has(w)
  // A shift they were taken off means they were on a roster: "not been rostered yet" would argue with "You are no longer on Wed, 30 Dec" just below it.
  const changed = whatChanged(me, shifts, wide.days.removed, requests, name, today), takenOff = changed.some(c => c.key.startsWith('g'))
  const next = { ...nextUp({ today, monday, next: coming, running: !!coming && !future(coming.start_time), worked, next_out: out(addDaysYmd(monday, 7)), this_out: out(monday), lately: past.some(s => s.start_time.slice(0, 10) >= addDaysYmd(monday, -28)) || takenOff, ever: takenOff || past.length > 0 || checked.sheets.length > 0 }), shift_id: coming?.shift_id ?? null }
  const openBreak = sheet ? breaksOf(sheet.allowances).find(b => !b.end) : undefined
  return {
    me: { id: me, first: id.preferred_name ?? id.first_name, last: id.last_name, position: id.position, color: id.color, employment_type: id.employment_type },
    timezone: tz, today, now: at,
    clock: { state: clockState(sheet, at), since: sheet?.clock_in ?? null, break_since: openBreak?.start ?? null, break_minutes: Number(sheet?.break_minutes) || 0 },
    shifts, next, with: mates,
    open: free.map(o => ({ id: o.id, adds_cents: adds.get(o.id) ?? null, start: o.start_time, end: o.end_time, role: o.role, notes: o.notes, lacks: null, auto: settings.open_rules[o.id]?.auto === true, asked: live.some(r => r.detail.kind === 'claim' && r.requester_id === me && r.detail.shift.shift_id === o.id) })),
    asks: myAsks(live, me, name, canTake), open_asks: opens,
    changed,
    weeks: [week(monday), week(last)], balances, leave_waiting: (leaveQ.data ?? []).length,
    papers: currentDocs(docs).map(d => ({ d, e: expiryState(d.expiry, today) })).filter(x => x.e.state === 'expired' || x.e.state === 'soon').map(({ d, e }) => ({ what: d.type in DOC_TYPES && d.type !== 'other' ? DOC_TYPES[d.type as keyof typeof DOC_TYPES] : d.name, words: e.words, expired: e.state === 'expired' })),
    years: yearsNow(((staffQ.data ?? []) as unknown as Array<YearsPerson & { first_name: string; preferred_name: string | null }>).map(p => ({ ...p, name: p.preferred_name || p.first_name })), today).map(y => ({ ...y, me: y.id === me })),
    handover: inbox.filter(m => m.is_broadcast && m.subject === HANDOVER && Date.parse(m.created_at) > now.getTime() - 36 * 3600_000).slice(0, 3).map(m => ({ id: m.id, from: m.sender?.first_name ?? 'The team', body: m.body, at: m.created_at })),
    notices: (notices as Array<{ id: string; title: string; body: string }>).slice(0, 3).map(n => ({ id: n.id, title: n.title, body: n.body })),
    unread: fresh.chat,
    on_call: standings.get(me)?.on_call ?? false,
    alerts_new: fresh.notices,
  }
}
