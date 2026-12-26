/**
 * TEAM-2 — what a staff member is told, what the owner is told back, and WHEN a phone is allowed to buzz.
 *
 * Nothing here is sent by a route "remembering" to send it. Notices are DERIVED from the stored state (the published
 * roster, open shifts, swap requests, leave answers, certificates, messages), so a change made by any screen, any agent
 * or the owner's own edit is noticed the same way, once. Each notice has a key; a key is only ever stored once.
 *
 * RIGHT TO DISCONNECT (Fair Work: an employee may refuse to monitor, read or respond to contact outside working hours
 * unless that is unreasonable; small business employers from 26 Aug 2025). The inbox shows a notice as soon as the person
 * opens the app. The BUZZ waits: outside the venue's day it is held to the next morning, or to the person's own next
 * shift if that is earlier, and a person can choose "only on days I work". Two things go straight through and are logged:
 * an owner's explicit "urgent", and a change to a shift that would otherwise arrive with under 12 hours' warning.
 *
 * Pure and client-safe: no database, no server imports.
 */
import { addDaysYmd } from '@/lib/date-au'
import { localWallClock } from './award-pay'
import { sayClock, sayTimes, timesIn } from './clock-words'
import { shiftInstant } from './roster-shape'
import { mondayOf } from './schedule-week'
import { requestWords as requestWordsRaw, shiftWords as shiftWordsRaw, stageOf, type ShiftRequest } from './shift-requests'
import { whyNotFree, type FreeCheck } from './who-is-free'

// The older shift helper asks the server's own locale tables for the day, which write "Sat, 26 Dec" on some machines and "Sat 26 Dec" on
// others. A notice is stored text: it reads one way wherever it was made.
const oneWay = (s: string) => timesIn('en', s).replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun),/g, '$1')
const shiftWords: typeof shiftWordsRaw = x => oneWay(shiftWordsRaw(x))
const requestWords: typeof requestWordsRaw = (r, name) => oneWay(requestWordsRaw(r, name))

/** staff_messages.thread_id for rows that are notices, not chat. Fixed ids: the column has no foreign key. */
export const NOTICE_THREAD = '0a71ce00-0000-4000-8000-000000000001'
export const OWNER_THREAD = '0a71ce00-0000-4000-8000-000000000002'
export const NOTICE_THREADS = [NOTICE_THREAD, OWNER_THREAD]

export type NoticeKind = 'roster' | 'hours' | 'days' | 'open' | 'ask' | 'answer' | 'leave' | 'query' | 'paper' | 'message' | 'details' | 'news' | 'todo' | 'o_request' | 'o_cant' | 'o_leave' | 'o_bank' | 'o_answer' | 'o_hours' | 'o_message' | 'o_details' | 'o_recipe'
export const TITLE: Record<NoticeKind, string> = {
  roster: 'Your roster', hours: 'Your hours were changed', days: 'When I can’t work', open: 'Open shift', ask: 'A colleague is asking you', answer: 'Your shift request', leave: 'Your leave', query: 'A question about your hours',
  paper: 'Certificate', message: 'New message', details: 'Your details', news: 'From your manager', todo: 'From your manager', o_request: 'A shift change is waiting for you', o_cant: "Someone can't work", o_leave: 'Leave request', o_bank: 'Bank details to confirm', o_answer: 'An answer about hours', o_hours: 'Someone says their hours are wrong', o_message: 'A message from your team', o_details: 'Details to check', o_recipe: 'A recipe to sign off',
}
export const LINK: Record<NoticeKind, string> = {
  roster: '/staff/portal/schedule', hours: '/staff/portal/timesheets', days: '/staff/portal/availability', open: '/staff/portal#open-shifts', ask: '/staff/portal', answer: '/staff/portal', leave: '/staff/portal/leave', query: '/staff/portal/timesheets',
  paper: '/staff/portal/documents', message: '/staff/portal/chat', details: '/staff/portal/details', news: '/staff/portal/messages', todo: '/staff/portal/handbook', o_request: '/dashboard/staff', o_cant: '/dashboard/staff', o_leave: '/dashboard/staff/leave', o_bank: '/staff/setup', o_answer: '/dashboard/staff/timesheets', o_hours: '/dashboard/staff/timesheets', o_message: '/staff/team', o_details: '/staff/setup', o_recipe: '/staff/papers',
}
export const kindOf = (key: string): NoticeKind => { const k = key.split('|')[0] as NoticeKind; return k in TITLE ? k : 'message' }

/** What a roster notice tells: the week is out, a shift moved, or one was taken away. Read from its own words, so notices stored before this say it too. */
export const newsOf = (kind: string, body: string): string => (kind === 'hours' ? 'hours_changed' : kind !== 'roster' ? kind : /\bmoved\b/.test(body) ? 'shift_moved' : /no longer on/.test(body) ? 'shift_removed' : 'roster')

export interface Draft {
  key: string; kind: NoticeKind; body: string
  /** The shift this is about (venue wall clock), so a late notice can be let through. */
  about?: string | null
  /** The owner's own words for why this could not wait. Only ever set from an owner's explicit choice. */
  urgent?: string | null
  /** Kept in the inbox only: no phone buzzes for it. */
  still?: boolean
  /** The staff member whose action caused it. */
  from?: string | null
}

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** 'Wed 23 Dec'. Spelled out here, not by the server's locale tables: this text is stored, and must read the same wherever it was made. */
export const day = (ymd: string) => { const d = new Date(ymd.slice(0, 10) + 'T12:00:00Z'); return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}` }
const cut = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t }

// ── The roster, as one line per week per person ─────────────────────────────────────────────────────────────────────────
export interface MyShift { start_time: string; end_time: string; /** Where it was before the last change, when it is the same shift moved. */ moved_from?: { start: string; end: string } | null }
const part = (s: MyShift) => `${s.start_time.slice(0, 16)}-${s.end_time.slice(11, 16)}`
const hours = (p: string) => sayTimes('en', p.slice(11, 16), p.slice(17)), sayPart = (p: string) => `${day(p)}, ${hours(p)}`
/** "Mon 28 Dec to Fri 1 Jan, 8 am to 4:06 pm": days that share the same times say them once. Parts come in date order. */
export function sayParts(parts: string[]): string {
  const sets = new Map<string, string[]>(); for (const p of parts) sets.set(hours(p), [...(sets.get(hours(p)) ?? []), p.slice(0, 10)])
  return [...sets].map(([times, days]) => {
    const runs: string[][] = []; for (const d of days) { const run = runs.at(-1); if (run && addDaysYmd(run.at(-1)!, 1) === d) run.push(d); else runs.push([d]) }
    return `${runs.map(r => (r.length > 1 ? `${day(r[0])} to ${day(r.at(-1)!)}` : day(r[0]))).join(', ')}, ${times}`
  }).join('; ')
}
export const rosterSig = (shifts: MyShift[]) => shifts.map(part).sort().join(',')

/**
 * What to tell one person about one week. `prevKey` is the key of the last roster notice they were given for that week,
 * which carries the shifts they were told about, so "what changed" is worked out from what they were actually told.
 * Only shifts still ahead are mentioned: nobody is told on Thursday that Monday moved.
 */
export function rosterDraft(week: string, shifts: MyShift[], prevKey: string | null, nowWall: string): Draft | null {
  const sig = rosterSig(shifts), key = `roster|${week}|${sig}`
  // Only the shifts are compared: a key may carry a number after them (planRows), for a week that went back to how it was.
  if (prevKey !== null && (prevKey.split('|')[2] ?? '') === sig) return null
  const ahead = (p: string) => p.slice(0, 16) > nowWall.slice(0, 16)
  const cur = sig ? sig.split(',') : []
  if (prevKey === null) {
    const up = cur.filter(ahead)
    if (!up.length) return null
    return { key, kind: 'roster', about: up[0].slice(0, 16) + ':00', body: `Your roster for the week of ${day(week)} is out. You have ${up.length === 1 ? '1 shift' : up.length + ' shifts'}: ${sayParts(up)}.` }
  }
  const old = (prevKey.split('|')[2] ?? '').split(',').filter(Boolean)
  let added = cur.filter(p => !old.includes(p) && ahead(p)), gone = old.filter(p => !cur.includes(p) && ahead(p))
  if (!added.length && !gone.length) return null
  const lines: string[] = []
  // TEAM-8 — a shift moved to another day is one change with an old and a new time, not one taken off and another put on.
  const cameFrom = (a: string) => { const m = shifts.find(s => part(s) === a)?.moved_from; return m ? part({ start_time: m.start, end_time: m.end }) : null }
  for (const g of [...gone]) {
    const to = added.find(a => cameFrom(a) === g) ?? added.find(a => a.slice(0, 10) === g.slice(0, 10) && cameFrom(a) === null) ?? added.find(a => a.slice(0, 10) === g.slice(0, 10))
    if (!to) continue
    lines.push(to.slice(0, 10) === g.slice(0, 10) ? `${day(g)} moved: now ${hours(to)}, was ${hours(g)}.` : `${sayPart(g)} moved to ${sayPart(to)}.`)
    added = added.filter(a => a !== to); gone = gone.filter(x => x !== g)
  }
  if (added.length) lines.push(`Added: ${sayParts(added)}.`)
  if (gone.length) lines.push(`You are no longer on: ${sayParts(gone)}.`)
  const first = [...cur.filter(p => !old.includes(p)), ...old.filter(p => !cur.includes(p))].filter(ahead).sort()[0]
  return { key, kind: 'roster', about: first ? first.slice(0, 16) + ':00' : null, body: `Your roster changed. ${lines.join(' ')}` }
}

// ── When the phone may buzz ─────────────────────────────────────────────────────────────────────────────────────────────
/** The venue's day, on its own clock. Outside it a non-urgent buzz waits. */
export interface Quiet { day_start: number; day_end: number }
export const QUIET_DEFAULT: Quiet = { day_start: 8, day_end: 20 }
export type QuietMode = 'evenings' | 'work_days'
export const WARNING_HOURS = 12
export interface Buzz { at: string; held: 'evening' | 'day_off' | null; why: 'urgent' | 'time_critical' | 'at_work' | null }
export interface BuzzIn {
  now: Date; tz: string; mode: QuietMode; at_work: boolean
  /** This person's shift starts from today on (venue wall clock), declined ones left out. */
  starts: string[]
  about?: string | null; urgent?: boolean; quiet?: Quiet
}

export function whenToBuzz(i: BuzzIn): Buzz {
  const nowIso = i.now.toISOString(), t = i.now.getTime(), q = i.quiet ?? QUIET_DEFAULT
  if (i.urgent) return { at: nowIso, held: null, why: 'urgent' }
  if (i.at_work) return { at: nowIso, held: null, why: 'at_work' }
  const wall = localWallClock(nowIso, i.tz), today = wall.slice(0, 10), hour = Number(wall.slice(11, 13))
  const ms = (naive: string) => shiftInstant(naive, i.tz).getTime()
  const morning = (ymd: string) => ms(`${ymd}T${String(q.day_start).padStart(2, '0')}:00:00`)
  const daytime = hour >= q.day_start && hour < q.day_end
  const next = i.starts.filter(s => ms(s) > t).sort()[0] ?? null
  const nextMorning = hour < q.day_start ? morning(today) : morning(addDaysYmd(today, 1))
  let release: number | null = null, held: Buzz['held'] = null
  if (i.mode === 'work_days') {
    if (!(daytime && i.starts.some(s => s.slice(0, 10) === today))) {
      held = 'day_off'
      // Their next work day: that morning, or the shift itself when it starts before the morning does.
      if (next) { const m = morning(next.slice(0, 10)); release = m > t ? Math.min(m, ms(next)) : ms(next) } else release = nextMorning
    }
  } else if (!daytime) { held = 'evening'; release = next ? Math.min(nextMorning, ms(next)) : nextMorning }
  if (release === null) return { at: nowIso, held: null, why: null }
  if (i.about && ms(i.about) < release + WARNING_HOURS * 3600_000) return { at: nowIso, held: null, why: 'time_critical' }
  return { at: new Date(release).toISOString(), held, why: null }
}

/** The owner's own phone: quiet from 9 pm to 7 am at the venue (the same window owner alerts already use). */
export function whenToBuzzOwner(now: Date, tz: string, about?: string | null): Buzz {
  const nowIso = now.toISOString(), wall = localWallClock(nowIso, tz), hour = Number(wall.slice(11, 13))
  if (hour >= 7 && hour < 21) return { at: nowIso, held: null, why: null }
  const release = shiftInstant(`${hour < 7 ? wall.slice(0, 10) : addDaysYmd(wall.slice(0, 10), 1)}T07:00:00`, tz).getTime()
  if (about && shiftInstant(about, tz).getTime() < release + WARNING_HOURS * 3600_000) return { at: nowIso, held: null, why: 'time_critical' }
  return { at: new Date(release).toISOString(), held: 'evening', why: null }
}

export function heldWords(held: Buzz['held'] | string | null, at: string, tz: string): string | null {
  if (!held) return null
  const w = localWallClock(at, tz)
  return `${held === 'day_off' ? 'Waiting for their next work day' : 'Waiting for the morning'}: ${day(w)} ${sayClock('en', w.slice(11, 16))}`
}

// ── The stored state the notices are read from ──────────────────────────────────────────────────────────────────────────
export interface HoursOf { in: string | null; out: string | null; break_minutes: number }
/** "finish 14:06 to 13:21, break 30 to 0 minutes": only what is different. */
export function hoursChange(was: HoursOf, now: HoursOf): string {
  const t = (x: string | null) => (x ? sayClock('en', x) : 'none')
  return [was.in !== now.in ? `start ${t(was.in)} to ${t(now.in)}` : '', was.out !== now.out ? `finish ${t(was.out)} to ${t(now.out)}` : '', was.break_minutes !== now.break_minutes ? `break ${was.break_minutes} to ${now.break_minutes} minutes` : ''].filter(Boolean).join(', ')
}
export interface Facts {
  now: Date; tz: string; today: string
  /** The Mondays whose whole week was read. A week only half in view is never called "changed". */
  weeks: string[]
  shifts: Array<{ id: string; staff_member_id: string; staff_name: string; start_time: string; end_time: string; published: boolean; source: 'roster' | 'added'; absent?: unknown; declined_at?: string | null; decline_reason?: string | null }>
  open: Array<{ id: string; start_time: string; end_time: string; role: string | null; /** Made by Aria's build of the week. */ built?: boolean }>
  requests: ShiftRequest[]
  free: FreeCheck
  /** Why this person can't ask for this open shift (skill, certificate). null = they can. */
  unfit?: (staffId: string, shift: { id: string; start_time: string }) => string | null
  /** TEAM-8 — could this person take the shift a colleague offered to everyone (swap-fit.ts)? Absent = being free is enough. */
  fits?: (staffId: string, r: ShiftRequest) => boolean
  leave: Array<{ id: string; staff_id: string; leave_type: string; start_date: string; end_date: string; status: string; decided_at: string | null; created_at: string; /** Why it was declined. */ why?: string | null; /** The manager said no to cancelling it, on this date. */ kept?: string | null }>
  /** TEAM-8 — approved leave a person has asked to cancel, not answered yet. `on` is the day they asked. */
  cancels?: Array<{ id: string; staff_id: string; leave_type: string; start_date: string; end_date: string; on: string; why: string | null }>
  /** Certificates that are close to their expiry date or past it (the newest of each kind only). */
  /** TEAM-3 — handbook pages to read and papers the owner asked for (handbook.ts), already worded. */
  todo?: Array<{ staff_id: string; key: string; body: string }>
  papers: Array<{ id: string; staff_id: string; label: string; state: 'soon' | 'expired'; words: string }>
  news: Array<{ id: string; title: string; body: string; priority: string; created_at: string }>
  messages: Array<{ id: string; sender_id: string; recipient_id: string | null; is_broadcast: boolean; subject: string; body: string; created_at: string; /** TEAM-2 — a group chat's members. */ members?: string[] }>
  /** The owner's own staff record, when they have no staff login: messages to it reach the owner. */
  owner_member?: string | null
  queries: Array<{ sheet_id: string; staff_member_id: string; at: string; text: string; day: string; answered: boolean; answer?: { text: string; at: string } | null }>
  /** TEAM-8 — what was done to a person's hours, in the words of the timesheet's own history (old, new, who, why), and what they say is wrong. */
  hours?: Array<{ staff_member_id: string; key: string; at: string; day: string; text: string }>
  claims?: Array<{ staff_member_id: string; sheet_id: string; at: string; day: string; text: string }>
  /** TEAM-8 — "can't work" requests a manager answered lately: one for a date, one for a whole usual week. */
  days?: Array<{ id: string; staff_id: string; at: string; yes: boolean; /** The date, with its hours when it is part of the day. null = the usual week. */ when: string | null; date: string | null }>
  /** TEAM-8 — times a manager changed on a timesheet: what the clock said and what it says now, on the venue's clock. */
  edits?: Array<{ sheet_id: string; staff_member_id: string; at: string; day: string; was: HoursOf; now: HoursOf; why: string | null }>
  /** Bank-detail changes a person has asked for that the owner has not yet confirmed. */
  bank: Array<{ staff_id: string; asked_at: string }>
  /** A new super fund or a finished tax form waiting for the owner, and money requests lately decided. */
  money?: Array<{ staff_id: string; what: 'super' | 'tax'; asked_at: string }>
  decided?: Array<{ staff_id: string; what: 'bank' | 'super'; asked_at: string; status: string }>
  /** Recipes someone says they can make, waiting for the owner to watch. */
  recipes?: Array<{ staff_id: string; recipe: string; recipe_id: string; asked_at: string }>
  people: Array<{ id: string; first: string; last: string }>
}
const DAY = 86_400_000
const LEAVE_WORDS: Record<string, string> = { annual: 'annual leave', sick: "sick or carer's leave", personal: 'personal leave', parental: 'parental leave', long_service: 'long service leave', unpaid: 'unpaid leave', compassionate: 'compassionate leave', other: 'leave' }
const span = (a: string, b: string) => (a === b ? day(a) : `${day(a)} to ${day(b)}`)

/** The one way times are written, for every sentence of ours. What a person wrote to somebody is left as they wrote it. */
const asSaid = (d: Draft): Draft => (['message', 'news', 'o_message'].includes(d.kind) ? d : { ...d, body: timesIn('en', d.body) })
/** Everything one person should be told, from what is stored now. `prevRoster`: week → key of their last roster notice. */
export function staffDrafts(f: Facts, me: string, prevRoster: Map<string, string>): Draft[] {
  const t = f.now.getTime(), out: Draft[] = [], nowWall = localWallClock(f.now.toISOString(), f.tz)
  const first = (id: string | null) => f.people.find(p => p.id === id)?.first || 'Someone'
  const name = (id: string | null) => (id === me ? 'You' : first(id))
  const future = (naive: string) => shiftInstant(naive, f.tz).getTime() > t
  const recent = (iso: string | null | undefined, days: number) => !!iso && t - Date.parse(iso) < days * DAY && Date.parse(iso) <= t + 60_000

  const mine = f.shifts.filter(s => s.published && s.staff_member_id === me)
  for (const w of f.weeks) {
    const d = rosterDraft(w, mine.filter(s => mondayOf(s.start_time.slice(0, 10)) === w), prevRoster.get(w) ?? null, nowWall)
    if (d) out.push(d)
  }
  const canTake = f.open.filter(o => future(o.start_time) && !whyNotFree(me, o.start_time, o.end_time, f.free) && !f.unfit?.(me, o))
  // TEAM-7 — a week Aria built can leave many hours to fill. They are one notice a week, not one for each shift.
  const lots = new Map<string, typeof canTake>()
  for (const o of canTake.filter(o => o.built)) { const w = mondayOf(o.start_time.slice(0, 10)); lots.set(w, [...(lots.get(w) ?? []), o]) }
  for (const [w, l] of lots) if (l.length > 1) out.push({ key: `open|week|${w}`, kind: 'open', about: l.map(o => o.start_time).sort()[0], body: `${l.length} shifts you could take are open in the week of ${Number(w.slice(8, 10))}/${Number(w.slice(5, 7))}. Tap to see them and ask.` })
  for (const o of canTake) {
    if (o.built && lots.get(mondayOf(o.start_time.slice(0, 10)))!.length > 1) continue
    out.push({ key: `open|${o.id}`, kind: 'open', about: o.start_time, body: `A shift is open: ${shiftWords({ shift_id: o.id, week_start: '', start: o.start_time, end: o.end_time, role: o.role })}${o.role ? ', ' + o.role : ''}. Tap to ask for it.` })
  }
  for (const r of f.requests) {
    const s = r.detail.shift
    if (stageOf(r) === 'colleague' && r.requester_id !== me && future(s.start) && (r.target_id === me || (!r.target_id && (f.fits ? f.fits(me, r) : !whyNotFree(me, s.start, s.end, f.free))))) {
      const who = first(r.requester_id)
      const body = r.detail.kind === 'swap' && r.detail.theirs ? `${who} wants to swap: their ${shiftWords(s)} for your ${shiftWords(r.detail.theirs)}.`
        : r.target_id ? `${who} is asking you to take their shift ${shiftWords(s)}.` : `${who} can't do ${shiftWords(s)} and is offering it. Tap if you can take it.`
      out.push({ key: `ask|${r.id}`, kind: 'ask', about: s.start, from: r.requester_id, body: body + (r.detail.message ? ` “${cut(r.detail.message, 120)}”` : '') })
    }
    const c = r.detail.closed
    if (c && recent(r.detail.closed_at, 3) && (r.requester_id === me || r.target_id === me)) {
      const words = requestWords(r, name).replace(/^You wants/, 'You asked for').replace(/^You is/, 'You are')
      if (c === 'approved') out.push({ key: `answer|${r.id}|approved`, kind: 'answer', about: s.start, body: `Approved: ${words}.` })
      if (c === 'declined') out.push({ key: `answer|${r.id}|declined`, kind: 'answer', body: `Not approved: ${words}. The roster stays as it was.` })
      if (c === 'filled' && r.requester_id === me) out.push({ key: `answer|${r.id}|filled`, kind: 'answer', body: `The open shift ${shiftWords(s)} went to someone else. Thanks for asking.` })
      if (c === 'peer_no' && r.requester_id === me) out.push({ key: `answer|${r.id}|peer_no`, kind: 'answer', about: s.start, body: `${first(r.target_id)} can't take ${shiftWords(s)}. It is still yours.` })
    }
  }
  for (const l of f.leave) {
    if (l.staff_id !== me || !recent(l.decided_at, 3) || (l.status !== 'approved' && l.status !== 'rejected' && l.status !== 'cancelled')) continue
    const what = `${LEAVE_WORDS[l.leave_type] ?? 'leave'} for ${span(l.start_date, l.end_date)}`
    if (l.status === 'approved' && l.kept) { out.push({ key: `leave|${l.id}|kept|${l.kept}`, kind: 'leave', body: `Your ${what} was not cancelled, so it still stands. Talk to your manager if you need to.` }); continue }
    if (l.status === 'cancelled') { out.push({ key: `leave|${l.id}|cancelled`, kind: 'leave', body: `Your ${what} has been cancelled, as you asked. Check your shifts for that time.` }); continue }
    out.push({ key: `leave|${l.id}|${l.status}`, kind: 'leave', body: l.status === 'approved' ? `Your ${what} was approved.` : `Your ${what} was not approved${l.why ? `: “${cut(l.why, 160)}”` : ''}. Your roster stays as it is.` })
  }
  for (const q of f.queries) if (q.staff_member_id === me && !q.answered && recent(q.at, 14)) out.push({ key: `query|${q.sheet_id}|${q.at}`, kind: 'query', body: `Your manager has a question about your hours on ${day(q.day)}: “${cut(q.text, 160)}” Answer it under Hours.` })
  for (const x of f.days ?? []) {
    if (x.staff_id !== me || !recent(x.at, 7) || (x.date && x.date < f.today)) continue
    out.push({ key: `days|${x.id}|${x.yes ? 'yes' : 'no'}`, kind: 'days', still: true, body: x.when
      ? x.yes ? `Your manager agreed that you can’t work ${x.when}.` : `Your manager did not agree that you can’t work ${x.when}. You can still be rostered then.`
      : x.yes ? 'Your manager agreed to the usual week you asked for. It counts from now.' : 'Your manager did not agree to the usual week you asked for. Your old days still stand.' })
  }
  for (const e of f.edits ?? []) {
    const what = hoursChange(e.was, e.now)
    if (e.staff_member_id === me && recent(e.at, 7) && what) out.push({ key: `hours|${e.sheet_id}|${e.at}`, kind: 'hours', body: `Your manager changed your hours on ${day(e.day)}: ${what}.${e.why ? ` They said: “${cut(e.why, 160)}”` : ''} Not right? Say so under Hours.` })
  }
  // The same change can be read from the sheet (above, in the person's language) and from its history: told once. What only the history knows, a removed,
  // added or corrected sheet and a claim the manager turned down, is told here.
  for (const h of f.hours ?? []) if (h.staff_member_id === me && recent(h.at, 3) && !out.some(x => x.key === `hours|${h.key}`)) out.push({ key: `hours|${h.key}`, kind: 'hours', body: `${day(h.day)}: ${cut(h.text, 260)}` })
  for (const x of f.todo ?? []) if (x.staff_id === me) out.push({ key: x.key, kind: 'todo', body: x.body })
  for (const d of f.papers) if (d.staff_id === me) out.push({ key: `paper|${d.id}|${d.state}`, kind: 'paper', body: `Your ${d.label}: ${d.words.toLowerCase()}. Add the new one under Certificates.` })
  // The person is always told about their own money details, so a request they did not make is seen.
  for (const b of f.bank) if (b.staff_id === me) out.push({ key: `details|bank|${b.asked_at}`, kind: 'details', body: 'You asked to change the bank account your pay goes to. It changes when your manager confirms it. If this was not you, tell your manager in person now.' })
  for (const x of f.decided ?? []) if (x.staff_id === me) out.push({ key: `details|${x.what}|${x.asked_at}|${x.status}`, kind: 'details', body: x.status === 'confirmed' ? `Your new ${x.what === 'bank' ? 'bank account' : 'super fund'} is confirmed and will be used from the next pay.` : `Your manager did not confirm your new ${x.what === 'bank' ? 'bank account' : 'super fund'}. Nothing has changed. Talk to them.` })
  for (const m of f.messages) {
    if (m.sender_id === me || !recent(m.created_at, 1) || !(m.recipient_id === me || m.is_broadcast || m.members?.includes(me))) continue
    out.push({ key: `message|${m.id}`, kind: 'message', from: m.sender_id, body: `${m.subject === 'Handover' ? 'Handover from ' + first(m.sender_id) : first(m.sender_id)}: ${cut(m.body, 140)}` })
  }
  for (const n of f.news) if (recent(n.created_at, 7)) out.push({ key: `news|${n.id}`, kind: 'news', urgent: n.priority === 'urgent' ? 'The owner marked this announcement urgent' : null, body: `${cut(n.title, 80)}: ${cut(n.body, 160)}` })
  return out.map(asSaid)
}

/** The mirror: what the owner is told because a staff member did something. `from` is always that staff member. */
export function ownerDrafts(f: Facts): Draft[] {
  const t = f.now.getTime(), out: Draft[] = []
  const full = (id: string | null) => { const p = f.people.find(x => x.id === id); return p ? `${p.first} ${p.last}`.trim() : 'Someone' }
  const future = (naive: string) => shiftInstant(naive, f.tz).getTime() > t
  for (const r of f.requests) if (stageOf(r) === 'owner' && r.requester_id && future(r.detail.shift.start)) out.push({ key: `o_request|${r.id}`, kind: 'o_request', from: r.requester_id, about: r.detail.shift.start, body: `${requestWords(r, full)}. Nothing moves until you say yes.` })
  for (const s of f.shifts) {
    if (!s.published || !s.declined_at || s.absent || s.source !== 'roster' || !future(s.start_time)) continue
    out.push({ key: `o_cant|${s.id}|${s.declined_at}`, kind: 'o_cant', from: s.staff_member_id, about: s.start_time, body: `${s.staff_name} can't work ${shiftWords({ shift_id: s.id, week_start: '', start: s.start_time, end: s.end_time, role: null })}${s.decline_reason ? `: “${cut(s.decline_reason, 120)}”` : ''}. Find cover on the Staff page.` })
  }
  for (const l of f.leave) if (l.status === 'pending' && t - Date.parse(l.created_at) < 3 * DAY && l.end_date >= f.today) out.push({ key: `o_leave|${l.id}`, kind: 'o_leave', from: l.staff_id, body: `${full(l.staff_id)} asked for ${LEAVE_WORDS[l.leave_type] ?? 'leave'}, ${span(l.start_date, l.end_date)}.` })
  for (const c of f.cancels ?? []) if (c.on >= addDaysYmd(f.today, -3)) out.push({ key: `o_leave|${c.id}|cancel|${c.on}`, kind: 'o_leave', from: c.staff_id, body: `${full(c.staff_id)} asked to cancel approved ${LEAVE_WORDS[c.leave_type] ?? 'leave'}, ${span(c.start_date, c.end_date)}${c.why ? `: “${cut(c.why, 160)}”` : ''}. It stands until you answer.` })
  for (const x of f.money ?? []) out.push({ key: `o_details|${x.staff_id}|${x.what}|${x.asked_at}`, kind: 'o_details', from: x.staff_id, body: x.what === 'super' ? `${full(x.staff_id)} asked to change their super fund. It does not change until you confirm it.` : `${full(x.staff_id)} filled in their tax form. Check it and apply it.` })
  for (const r of f.recipes ?? []) out.push({ key: `o_recipe|${r.staff_id}|${r.recipe_id}|${r.asked_at}`, kind: 'o_recipe', from: r.staff_id, body: `${full(r.staff_id)} says they can make ${cut(r.recipe, 60)}. Watch them make it, then sign it off.` })
  for (const m of f.messages) if (f.owner_member && m.sender_id !== f.owner_member && (m.recipient_id === f.owner_member || m.members?.includes(f.owner_member)) && t - Date.parse(m.created_at) < DAY) out.push({ key: `o_message|${m.id}`, kind: 'o_message', from: m.sender_id, body: `${full(m.sender_id)}: ${cut(m.body, 140)}` })
  for (const q of f.queries) if (q.answer && t - Date.parse(q.answer.at) < 3 * DAY) out.push({ key: `o_answer|${q.sheet_id}|${q.at}`, kind: 'o_answer', from: q.staff_member_id, body: `${full(q.staff_member_id)} answered your question about ${day(q.day)}: “${cut(q.answer.text, 160)}”` })
  for (const c of f.claims ?? []) if (t - Date.parse(c.at) < 3 * DAY) out.push({ key: `o_hours|${c.sheet_id}|${c.at}`, kind: 'o_hours', from: c.staff_member_id, body: `${full(c.staff_member_id)}, ${day(c.day)}: ${cut(c.text, 240)}` })
  for (const b of f.bank) out.push({ key: `o_bank|${b.staff_id}|${b.asked_at}`, kind: 'o_bank', from: b.staff_id, body: `${full(b.staff_id)} asked to change the bank account their pay goes to. It does not change until you confirm it. Check with them in person or on the number you already have.` })
  return out.map(asSaid)
}

/** Several notices released together are one buzz, not five. */
export function buzzText(rows: Array<{ subject: string; body: string }>, owner = false): { title: string; body: string; url: string } {
  const k = kindOf(rows[0].subject)
  if (rows.length === 1) return { title: TITLE[k], body: cut(rows[0].body, 180), url: LINK[k] }
  const kinds = [...new Set(rows.map(r => TITLE[kindOf(r.subject)]))]
  return { title: `${rows.length} new notices`, body: cut(kinds.join(', '), 180), url: owner ? '/dashboard/staff' : '/staff/portal/messages' }
}
