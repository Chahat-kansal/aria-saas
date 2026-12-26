/**
 * TEAM-8 (bar 15) — a staff member's own weeks, drawn from the same timecard the manager reads (timesheet-card-load.ts), so the two can never
 * say different hours or dollars. What is only for the manager is left behind here: who else is on the team, what the clock was unsure about,
 * and why a line is locked for them. Server only; the caller has worked out who the person is.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRowsFor } from '@/lib/pos/read-all'
import { addDaysYmd } from '@/lib/date-au'
import { claimsOn, type Claim, type ClaimRow } from './hours-claims'
import { loadTimecard } from './timesheet-card-load'
import type { CardLeave, CardLine, Timecard } from './timesheet-card'

export interface MySheet { id: string; in: string; out: string | null; break_min: number; hours: number | null; approved: boolean; running: boolean }
export interface MyDay { day: string; rostered: Array<{ start: string; end: string; break_min: number }>; sheets: MySheet[]; leave: CardLeave[]; total_hours: number; lines: CardLine[] }
export interface MyClaim extends Claim { sheet_id: string }
export interface MyWeek {
  from: string; to: string; /** The last day has gone. */ finished: boolean
  days: MyDay[]; totals: CardLine[]; total_hours: number; pay_cents: number | null
  confirmed: boolean; can_confirm: boolean; paid: boolean; state: Timecard['state']
  /** Every change after the clock: old, new, who and why. */
  history: Array<{ day: string; text: string }>
  corrections: Array<{ day: string; old: string; now: string; text: string; pay_cents: number | null }>
  claims: MyClaim[]
}
const toYou = (s: string) => s.replace('Approved by your rule on', 'Approved on').replace('clocked them out', 'clocked you out')
const lineToYou = (l: CardLine): CardLine => ({ ...l, reason: l.reason.replace('their usual day length is not set (Leave, Balances)', 'your usual day length is not set. Ask your manager').replace('their employment type', 'your employment type') })

export function myWeek(c: Omit<Timecard, 'sees_pay'>, claims: MyClaim[], today: string): MyWeek {
  const sheets = c.days.flatMap(d => d.sheets), finished = c.to < today
  return {
    from: c.from, to: c.to, finished,
    days: c.days.map(d => ({ day: d.day, rostered: d.rostered.map(r => ({ start: r.start, end: r.end, break_min: r.break_min })), sheets: d.sheets.map(s => ({ id: s.id, in: s.in, out: s.out, break_min: s.break_min, hours: s.hours, approved: s.approved, running: s.running })), leave: d.leave, total_hours: d.total_hours, lines: d.lines.map(lineToYou) })),
    totals: c.totals.map(lineToYou), total_hours: c.total_hours, pay_cents: c.pay_cents,
    confirmed: c.confirmed, can_confirm: finished && !c.confirmed && sheets.length > 0 && sheets.every(s => s.out), paid: c.paid, state: c.state,
    history: c.history.map(h => ({ day: h.day, text: toYou(h.text) })), corrections: c.corrections.map(x => ({ day: x.day, old: x.old, now: x.now, text: x.text, pay_cents: x.pay_cents })),
    claims: claims.filter(x => x.day >= c.from && x.day <= c.to && x.state !== 'replaced' && x.state !== 'withdrawn'),
  }
}

/** Newest first. Throws when any part cannot be read: a week is never drawn from half its facts. */
export async function loadMyWeeks(me: { business_id: string; staff_member_id: string }, thisMonday: string, weeks: number, today: string, now?: Date): Promise<MyWeek[]> {
  const cards = await Promise.all(Array.from({ length: weeks }, (_, i) => loadTimecard(me.business_id, me.staff_member_id, addDaysYmd(thisMonday, -7 * i), { viewerStaffId: me.staff_member_id, now })))
  const got = cards.filter((c): c is NonNullable<typeof c> => !!c), ids = got.flatMap(c => c.days.flatMap(d => d.sheets.map(s => s.id)))
  const { data, error } = await allRowsFor<ClaimRow & { id: string }>(ids, some => supabaseAdmin.from('pos_timesheets').select('id,allowances,approved,approved_at,staff_confirmed_at').eq('business_id', me.business_id).eq('staff_member_id', me.staff_member_id).in('id', some).order('id'))
  if (error) throw new Error('pos_timesheets read failed: ' + error.message)
  // A missing day somebody has since added is dealt with, though it sits on another day's timesheet.
  const filled = new Map(got.flatMap(c => c.days.flatMap(d => d.sheets.map(s => [s.id, d.day] as const))))
  const claims = (data ?? []).flatMap(r => claimsOn(r).map(c => ({ ...c, sheet_id: r.id, state: c.state === 'waiting' && filled.get(r.id) !== c.day && [...filled].some(([id, d]) => id !== r.id && d === c.day) ? 'changed' as const : c.state })))
  return got.map(c => myWeek(c, claims, today))
}
