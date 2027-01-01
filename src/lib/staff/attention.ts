/**
 * TEAM-1 — WHAT NEEDS THE OWNER, about the team, in the order it would hurt. One read behind the "Needs you" card.
 * Facts only: every line comes from a stored row. No model call, no message sent. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { getRevenueForRange } from '@/lib/aria/revenue-snapshot'
import { ratesStale } from './award-rules'
import { costFor } from './cover'
import { shiftInstant } from './roster-shape'
import { localWallClock } from './award-pay'
import { shiftForClockIn, type RosteredShift } from './rostered'
import type { Checked } from './timesheet-check'
import { venueMonday } from './schedule-week'
import { loadAuto } from './auto-roster-store'
import { loadSites } from './sites'
import { requestWords, stageOf, type ShiftRequest } from './shift-requests'
import { loadPicture, loadRequests } from './shift-requests-store'
import { currentDocs, expiryState, loadStaffDocs, DOC_TYPES } from './staff-docs'
import { comingUp } from './people-store'
import type { DueDate } from './people'
import { needsYou, type NeedsPaper } from '@/lib/licence/papers'
import { papersOf } from '@/lib/licence/papers-remind'
import { loadCheckedDays } from './timesheet-check-load'
import { loadSuperPays } from './super-due-load'
import { loadUnmarked } from '@/lib/bookings/unmarked'
import type { Unmarked } from '@/lib/bookings/no-show'
import { refundsOwed } from '@/lib/payments/owed'
import { depositsOwed } from '@/lib/bookings/deposit-pay'
import { readyToOffer } from '@/lib/bookings/waitlist'
import { overdueAccounts } from '@/lib/accounts/ledger'
import type { SuperPay } from './super-due'

const CONFIRM_WITHIN_H = 48
const LATE_AFTER_MIN = 10

/** Today so far: finished shifts, plus everyone still on up to this minute, against today's sales. */
export interface LabourToday { wages_cents: number; unknown_pay: number; on_now: number; sales: number; pct: number | null }
export interface LabourWeek { from: string; to: string; /** Hours paid beyond those worked, to reach the award's shortest shift. */ topup_hours?: number; worked_cents: number; unknown_pay: number; hours: number; sales: number; pct: number | null; days: Array<{ date: string; worked_cents: number; hours: number }> }
export interface Attention {
  today: string; timezone: string
  cant_work: Array<{ shift_id: string; name: string; reason: string | null; start: string; end: string; role: string | null }>
  requests: Array<{ id: string; words: string; message: string | null; cost_change_cents: number | null; cost_known: boolean }>
  with_colleague: number
  open: Array<{ id: string; start: string; end: string; role: string | null; asked: number }>
  not_confirmed: Array<{ name: string; start: string }>
  late_now: Array<{ name: string; start: string; minutes: number }>
  on_now: Array<{ name: string; since: string }>
  leave: Array<{ id: string; staff_id: string; name: string; type: string; from: string; to: string; shifts_affected: number }>
  papers: Array<{ staff_id: string; name: string; what: string; words: string; expired: boolean; next_shift: string | null }>
  /** M277 — the shop's own licences, insurance and lease, near their end or past it. null = could not be read. */
  shop_papers?: NeedsPaper[] | null
  /** MS-MONEY (M93d) — online orders paid by card, called off, and not refunded. null = could not be read. */
  refunds_owed?: Array<{ id: string; order_number: string; cents: number }> | null
  /** MS-BOOK — deposits of cancelled bookings nobody has sent back; people waiting who could have a table now; trade accounts past their date. null = could not be read. */
  deposits_owed?: Array<{ id: string; name: string; cents: number }> | null
  waitlist?: Array<{ id: string; name: string; party: number; kind: 'online' | 'door'; date: string; time: string | null }> | null
  accounts_late?: { accounts: number; cents: number; worst: string; late: number } | null | 'unread'
  /** TEAM-3 — dates about people that are due within a week or already past (people.ts). null = could not be read. */
  dates: DueDate[] | null
  sheets: { look: number; clean: number; weeks: string[] }
  labour: LabourWeek
  labour_today: LabourToday
  /** Set once the yearly award change has passed since Aria last read the rates. */
  rates_note: string | null
  /** TEAM-5 — weeks Aria built by itself that are still waiting for the owner. */
  built: Array<{ week: string; outlet: string | null; site: string | null; shifts: number; gaps: number; held: string | null }>
  /** M15 — super on approved pay runs that is past its date, or due within days, and not marked as sent. null = could not be read. */
  super: { late: SuperDueRow | null; soon: SuperDueRow | null } | null
  /** MS-OFF-SWITCH — bookings on a past day that nobody marked either way. null = none, or they could not be read. */
  unmarked: Unmarked | null
}
export interface SuperDueRow { run_id: string; runs: number; cents: number; due: string; pay_day: string }
/** One row for all the late runs and one for all that are nearly due, each opening the oldest. */
export function superRows(runs: Array<Pick<SuperPay, 'run_id' | 'state' | 'unsent_cents' | 'due' | 'pay_day'>>): { late: SuperDueRow | null; soon: SuperDueRow | null } {
  const row = (state: SuperPay['state']): SuperDueRow | null => {
    const mine = runs.filter(r => r.state === state).sort((a, b) => a.due.localeCompare(b.due))
    return mine.length ? { run_id: mine[0].run_id, runs: mine.length, cents: mine.reduce((t, r) => t + r.unsent_cents, 0), due: mine[0].due, pay_day: mine[0].pay_day } : null
  }
  return { late: row('late'), soon: row('soon') }
}

export function labourWeek(from: string, to: string, sheets: Array<{ date: string; pay_cents: number | null; hours: number | null; topup_hours?: number }>, sales: number): LabourWeek {
  const days = new Map<string, { worked_cents: number; hours: number }>()
  let unknown = 0
  for (const s of sheets) {
    if (s.hours === null) continue
    const d = days.get(s.date) ?? { worked_cents: 0, hours: 0 }
    d.hours += s.hours
    if (s.pay_cents === null) unknown++; else d.worked_cents += s.pay_cents
    days.set(s.date, d)
  }
  const worked = [...days.values()].reduce((t, d) => t + d.worked_cents, 0)
  // One person with no pay rate makes the percentage a guess, so there is none.
  const topup = +sheets.reduce((t, s) => t + (s.topup_hours ?? 0), 0).toFixed(1)
  return { from, to, ...(topup ? { topup_hours: topup } : {}), worked_cents: worked, unknown_pay: unknown, hours: +[...days.values()].reduce((t, d) => t + d.hours, 0).toFixed(1), sales, pct: sales > 0 && worked > 0 && !unknown ? +(worked / 100 / sales * 100).toFixed(1) : null, days: [...days].sort().map(([date, d]) => ({ date, worked_cents: d.worked_cents, hours: +d.hours.toFixed(1) })) }
}

export async function costChange(businessId: string, r: ShiftRequest): Promise<{ change: number | null; known: boolean }> {
  const s = r.detail.shift
  const g = (x: typeof s) => ({ id: x.shift_id, start: x.start, end: x.end, break_minutes: x.break_minutes ?? 0, role: x.role })
  if (r.detail.kind === 'claim') { const c = (await costFor(businessId, g(s), [String(r.requester_id)])).get(String(r.requester_id)) ?? null; return { change: c, known: c !== null } }
  const a = String(r.requester_id), b = String(r.target_id)
  const mine = await costFor(businessId, g(s), [a, b])
  const theirs = r.detail.theirs ? await costFor(businessId, g(r.detail.theirs), [a, b]) : null
  const all = [mine.get(a), mine.get(b), ...(theirs ? [theirs.get(a), theirs.get(b)] : [])]
  if (all.some(v => v == null)) return { change: null, known: false }
  return { change: (mine.get(b)! - mine.get(a)!) + (theirs ? theirs.get(a)! - theirs.get(b)! : 0), known: true }
}

/** Published shifts that have started with no clock-in and no "I can't". Someone else reading this needs the same answer (late-alert.ts). */
export function lateShifts<T extends Pick<RosteredShift, 'staff_member_id' | 'start_time' | 'declined_at'>>(shifts: T[], sheets: Array<{ staff_member_id: string | null; date: string; from: string }>, t: number, tz: string): T[] {
  return shifts.filter(s => t - shiftInstant(s.start_time, tz).getTime() > LATE_AFTER_MIN * 60_000 && !s.declined_at && !sheets.some(c => c.staff_member_id === s.staff_member_id && shiftForClockIn([s], c.staff_member_id, `${c.date}T${c.from}`)))
}

export async function labourToday(businessId: string, today: string, tz: string, sheets: Checked[], now: Date): Promise<LabourToday> {
  const mine = sheets.filter(s => s.date === today), on = sheets.filter(s => s.running && s.staff_member_id), wall = localWallClock(now.toISOString(), tz)
  const [sales, live] = await Promise.all([getRevenueForRange(businessId, today, today, tz), Promise.all(on.map(async s => {
    // Someone who came on before midnight is only counted from midnight: this is today's line.
    const start = s.date === today ? `${s.date}T${s.from}:00` : `${today}T00:00:00`
    return wall.slice(0, 16) <= start.slice(0, 16) ? 0 : (await costFor(businessId, { id: s.id, start, end: wall.slice(0, 16) + ':00', break_minutes: 0, role: null }, [s.staff_member_id!])).get(s.staff_member_id!) ?? null
  }))])
  const all = [...mine.filter(s => !s.running && s.hours !== null).map(s => s.pay_cents), ...live], unknown = all.filter(c => c === null).length, wages = all.reduce<number>((a, c) => a + (c ?? 0), 0)
  return { wages_cents: wages, unknown_pay: unknown, on_now: on.length, sales: sales.revenue, pct: !unknown && wages > 0 && sales.revenue > 0 ? +(wages / 100 / sales.revenue * 100).toFixed(1) : null }
}

async function builtWaiting(bid: string, today: string): Promise<Attention['built']> {
  const builds = (await loadAuto(bid)).builds.filter(b => b.how === 'auto' && addDaysYmd(b.week, 6) >= today)
  if (!builds.length) return []
  const [{ data, error }, sites] = await Promise.all([supabaseAdmin.from('pos_rosters').select('outlet_id,week_start,published,status').eq('business_id', bid).in('week_start', builds.map(b => b.week)), loadSites(bid)])
  if (error) throw new Error('pos_rosters read failed: ' + error.message)
  return builds.flatMap(b => {
    const r = ((data ?? []) as Array<{ outlet_id: string; week_start: string; published: boolean | null; status: string | null }>).find(x => x.week_start === b.week && x.outlet_id === b.outlet)
    return r && !r.published && r.status !== 'published' ? [{ week: b.week, outlet: b.outlet, site: sites.length > 1 ? sites.find(s => s.id === b.outlet)?.name ?? null : null, shifts: b.shifts.length, gaps: b.gaps.length, held: b.held ?? null }] : []
  })
}

export async function loadAttention(businessId: string, now = new Date()): Promise<Attention> {
  const pic = await loadPicture(businessId, undefined, undefined, now), { today, timezone: tz } = pic
  const monday = venueMonday(tz, now), lastMonday = addDaysYmd(monday, -7)
  const [requests, checked, docs, staffQ, sales, dates, built, superDue, unmarked] = await Promise.all([
    loadRequests(businessId, today), loadCheckedDays(businessId, lastMonday, today, { now }), loadStaffDocs(businessId),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,status').eq('business_id', businessId),
    getRevenueForRange(businessId, monday, today, tz),
    comingUp(businessId, today, 7).catch(e => { console.error('[attention] people dates failed:', e instanceof Error ? e.message : e); return null }),
    builtWaiting(businessId, today).catch(e => { console.error('[attention] built rosters failed:', e instanceof Error ? e.message : e); return [] as Attention['built'] }),
    loadSuperPays(businessId, now).then(x => superRows(x.pays)).catch(e => { console.error('[attention] super on pay runs failed:', e instanceof Error ? e.message : e); return null }),
    loadUnmarked(businessId, today).catch(e => { console.error('[attention] unmarked bookings failed:', e instanceof Error ? e.message : e); return null }),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  const people = new Map(((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string; preferred_name: string | null; status: string | null }>).map(p => [p.id, p]))
  const name = (id: string | null) => { const p = id ? people.get(id) : undefined; return p ? `${p.preferred_name || p.first_name} ${p.last_name}`.trim() : 'Someone' }
  const instant = (s: string) => shiftInstant(s, tz).getTime(), t = now.getTime()
  const coming = pic.days.shifts.filter(s => s.published && instant(s.end_time) > t)
  const ready = requests.filter(r => stageOf(r) === 'owner' && instant(r.detail.shift.start) > t)
  const costs = await Promise.all(ready.slice(0, 20).map(r => costChange(businessId, r)))

  // "Late" only means something where people clock in.
  const clocks = checked.sheets.length > 0
  const clocked = checked.sheets.filter(s => s.date >= addDaysYmd(today, -1))
  const late = clocks ? lateShifts(coming, clocked, t, tz) : []
  const leave = pic.leave.filter(l => l.status === 'pending' && l.end_date >= today)
  const papers = currentDocs(docs).filter(d => people.get(d.staff_id)?.status === 'active').map(d => ({ d, e: expiryState(d.expiry, today) })).filter(x => x.e.state === 'expired' || x.e.state === 'soon')
  const waiting = checked.sheets.filter(s => !s.approved && !s.running)
  const shopPapers = await papersOf(businessId).then(r => needsYou(r, today)).catch(e => { console.error('[attention] shop papers not read:', (e as Error).message); return null })
  const owed = await refundsOwed(businessId, now).catch(e => { console.error('[attention] owed refunds not read:', (e as Error).message); return null })
  const missed = (what: string) => (e: unknown) => { console.error(`[attention] ${what} not read:`, (e as Error).message); return null }
  const [depositsBack, waiting4table, accountsLate] = await Promise.all([depositsOwed(businessId).catch(missed('deposits')), readyToOffer(businessId, now).catch(missed('waitlist')), overdueAccounts(businessId, now.getTime()).catch(e => { missed('accounts')(e); return 'unread' as const })])
  return {
    refunds_owed: owed, deposits_owed: depositsBack, waitlist: waiting4table, accounts_late: accountsLate,
    built, super: superDue, unmarked,
    shop_papers: shopPapers,
    today, timezone: tz,
    cant_work: coming.filter(s => s.declined_at && !(s.absent && pic.days.open.some(o => o.start_time.slice(0, 16) === s.start_time.slice(0, 16) && o.end_time.slice(0, 16) === s.end_time.slice(0, 16))) && s.source === 'roster' && instant(s.start_time) > t).map(s => ({ shift_id: s.id, name: s.staff_name, reason: s.decline_reason ?? null, start: s.start_time, end: s.end_time, role: s.role })),
    requests: ready.slice(0, 20).map((r, i) => ({ id: r.id, words: requestWords(r, name), message: r.detail.message, cost_change_cents: costs[i].change, cost_known: costs[i].known })),
    with_colleague: requests.filter(r => stageOf(r) === 'colleague' && instant(r.detail.shift.start) > t).length,
    open: pic.days.open.filter(o => instant(o.start_time) > t).map(o => ({ id: o.id, start: o.start_time, end: o.end_time, role: o.role, asked: ready.filter(r => r.detail.kind === 'claim' && r.detail.shift.shift_id === o.id).length })),
    not_confirmed: coming.filter(s => s.source === 'roster' && !s.confirmed_by_staff && !s.declined_at && instant(s.start_time) > t && instant(s.start_time) - t < CONFIRM_WITHIN_H * 3600_000).map(s => ({ name: s.staff_name, start: s.start_time })),
    late_now: late.map(s => ({ name: s.staff_name, start: s.start_time, minutes: Math.round((t - instant(s.start_time)) / 60_000) })),
    on_now: checked.sheets.filter(s => s.running).map(s => ({ name: s.name, since: s.from })),
    leave: leave.map(l => ({ id: l.id, staff_id: l.staff_id, name: name(l.staff_id), type: l.leave_type, from: l.start_date, to: l.end_date, shifts_affected: coming.filter(s => s.staff_member_id === l.staff_id && s.start_time.slice(0, 10) >= l.start_date && s.start_time.slice(0, 10) <= l.end_date).length })),
    papers: papers.sort((a, b) => String(a.d.expiry).localeCompare(String(b.d.expiry))).map(({ d, e }) => ({ staff_id: d.staff_id, name: name(d.staff_id), what: d.type in DOC_TYPES && d.type !== 'other' ? DOC_TYPES[d.type as keyof typeof DOC_TYPES] : d.name, words: e.words, expired: e.state === 'expired', next_shift: coming.find(s => s.staff_member_id === d.staff_id && instant(s.start_time) > t)?.start_time ?? null })),
    dates,
    sheets: { look: waiting.filter(s => s.issues.length).length, clean: waiting.filter(s => s.clean).length, weeks: [...new Set(waiting.map(s => (s.date >= monday ? monday : lastMonday)))].sort() },
    labour: labourWeek(monday, today, checked.sheets.filter(s => s.date >= monday), sales.revenue),
    rates_note: ratesStale(today),
    labour_today: await labourToday(businessId, today, tz, checked.sheets, now),
  }
}
