/**
 * TEAM-1 — the staff member's own clock: in, break, back, out, from their phone.
 *
 * It writes the same pos_timesheets row the till PIN writes, so there is one record of worked time. Break start and end
 * times are kept as entries in `allowances` (jsonb, default [], read by nothing until now); `break_minutes` stays the figure
 * every other reader uses. The owner still approves every timesheet.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueHm, venueYmd } from '@/lib/ui/venue-time'
import { resolveHourlyRateCents } from './pay-rates'
import { computeHours } from './timesheets'
import { addDaysYmd } from '@/lib/date-au'
import { localWallClock } from './award-pay'
import { shiftInstant } from './roster-shape'
import { loadTeamDays, shiftForClockIn } from './rostered'

export interface BreakEntry { type: 'break'; start: string; end: string | null }
export interface ClockRow { id: string; clock_in: string; clock_out: string | null; break_minutes: number | null; pay_rate_cents: number | null; allowances: unknown; notes: string | null }
type Entry = BreakEntry | { type: 'source'; value: 'phone' } | { type: 'finish_entered_later'; at: string } | Record<string, unknown>

/** Longer than this and nobody is still at work: the clock-out was missed. */
export const LONGEST_SHIFT_HOURS = 16

export const entriesOf = (raw: unknown): Entry[] => (Array.isArray(raw) ? raw.filter((e): e is Entry => !!e && typeof e === 'object') : [])
export const breaksOf = (raw: unknown): BreakEntry[] => entriesOf(raw).filter((e): e is BreakEntry => e.type === 'break' && typeof (e as BreakEntry).start === 'string')
export const isFromPhone = (raw: unknown) => entriesOf(raw).some(e => e.type === 'source' && (e as { value?: string }).value === 'phone')
export const finishedLater = (raw: unknown) => entriesOf(raw).some(e => e.type === 'finish_entered_later')

export function breakMinutes(raw: unknown, until: string): number {
  // TEAM-3 — an unpaid break is counted in whole minutes, rounded DOWN: 29 min 40 s off the floor is 29 unpaid minutes, not 30.
  return Math.floor(breaksOf(raw).reduce((m, b) => m + Math.max(0, Date.parse(b.end ?? until) - Date.parse(b.start)), 0) / 60_000 + 1e-6)
}
/**
 * BREAK-KEEP-1 — break minutes on the row that no tap accounts for: a manager typed them on a shift still running. The next break tap, or the
 * clock-out, counted taps only and wiped them, which paid the person for the break.
 */
export const typedMinutes = (row: Pick<ClockRow, 'break_minutes' | 'allowances'>): number =>
  Math.max(0, (Number(row.break_minutes) || 0) - breakMinutes(entriesOf(row.allowances).filter(e => e.type !== 'break' || !!(e as BreakEntry).end), new Date().toISOString()))
export function clockState(row: Pick<ClockRow, 'clock_in' | 'clock_out' | 'allowances'> | null, now: string): 'out' | 'working' | 'on_break' | 'missed_out' {
  if (!row || row.clock_out) return 'out'
  if (Date.parse(now) - Date.parse(row.clock_in) > LONGEST_SHIFT_HOURS * 3600_000) return 'missed_out'
  return breaksOf(row.allowances).some(b => !b.end) ? 'on_break' : 'working'
}

const COLS = 'id,clock_in,clock_out,break_minutes,pay_rate_cents,allowances,notes'
type Who = { business_id: string; staff_member_id: string }
type Result = { ok: true; row: ClockRow } | { ok: false; error: string; status: number }
const no = (error: string, status = 409): Result => ({ ok: false, error, status })

export async function openSheet(who: Who): Promise<ClockRow | null> {
  // A till PIN clock-in stores the till login; both ways in must be seen, or the same person is on the clock twice.
  const { data: m, error: e } = await supabaseAdmin.from('staff_members').select('pos_staff_id').eq('id', who.staff_member_id).eq('business_id', who.business_id).maybeSingle()
  if (e) throw new Error('staff_members read failed: ' + e.message)
  const till = (m as { pos_staff_id: string | null } | null)?.pos_staff_id
  let q = supabaseAdmin.from('pos_timesheets').select(COLS).eq('business_id', who.business_id).is('clock_out', null)
  q = till ? q.or(`staff_member_id.eq.${who.staff_member_id},staff_id.eq.${till}`) : q.eq('staff_member_id', who.staff_member_id)
  const { data, error } = await q.order('clock_in', { ascending: false }).limit(1)
  if (error) throw new Error('pos_timesheets read failed: ' + error.message)
  return ((data ?? []) as ClockRow[])[0] ?? null
}

/** TEAM-3 — where this shift is, when the roster says: the site of the published shift being clocked on for. Never guessed, and never in the way of clocking on. */
async function clockInSite(who: Who, at: string, tz: string): Promise<string | null> {
  try {
    const wall = localWallClock(at, tz), day = wall.slice(0, 10), team = await loadTeamDays(who.business_id, addDaysYmd(day, -1), addDaysYmd(day, 1), tz)
    return shiftForClockIn(team.shifts.filter(s => s.published), who.staff_member_id, wall)?.outlet_id ?? null
  } catch (e) { console.error('[clock] the site was not worked out:', e instanceof Error ? e.message : String(e)); return null }
}

export type ClockAction =
  | { action: 'in' } | { action: 'break_start' } | { action: 'break_end' }
  | { action: 'out'; break_minutes?: number | null }
  | { action: 'missed_out'; finished_at: string; break_minutes?: number | null }

/**
 * TEAM-2 — how a punch arrived. `id` makes a clock-in safe to send twice (the same id cannot be saved twice); `extra`
 * entries (clocked offline, distance from the venue, a photo) are written in the same save as the punch itself.
 */
export interface ClockOpts { source?: 'phone' | 'kiosk'; device?: string | null; id?: string; extra?: Array<Record<string, unknown>> }
export const DUPLICATE = 'duplicate'

export async function runClock(who: Who, a: ClockAction, now = new Date(), opts: ClockOpts = {}): Promise<Result> {
  const extra = opts.extra ?? []
  const at = now.toISOString(), open = await openSheet(who), state = clockState(open, at), tz = await resolveBusinessTimezone(who.business_id)
  if (a.action === 'in') {
    if (state === 'missed_out') return no(`You did not clock out on ${venueYmd(open!.clock_in, tz)}. Add that finish time first.`)
    if (open) return no('You are already clocked in.')
    const { data: m, error: e } = await supabaseAdmin.from('staff_members').select('first_name,last_name,pos_staff_id').eq('id', who.staff_member_id).eq('business_id', who.business_id).maybeSingle()
    if (e || !m) return no(e?.message ?? 'Your staff record was not found.', e ? 500 : 404)
    const rate = await resolveHourlyRateCents(who.business_id, who.staff_member_id, now, venueHm(at, tz), tz, supabaseAdmin)
    const outlet = await clockInSite(who, at, tz)
    const { data, error } = await supabaseAdmin.from('pos_timesheets').insert({
      business_id: who.business_id, staff_id: m.pos_staff_id ?? who.staff_member_id, staff_member_id: who.staff_member_id, staff_name: `${m.first_name} ${m.last_name}`.trim(),
      clock_in: at, pay_rate_cents: rate, status: 'active', break_minutes: 0, allowances: [{ type: 'source', value: opts.source ?? 'phone', ...(opts.device ? { device: opts.device } : {}) }, ...extra], updated_at: at,
      ...(opts.id ? { id: opts.id } : {}), ...(outlet ? { outlet_id: outlet } : {}),
    }).select(COLS).single()
    if (error) return (error as { code?: string }).code === '23505' ? no(DUPLICATE, 409) : no(error.message, 500)
    return { ok: true, row: data as ClockRow }
  }
  if (!open) return no('You are not clocked in.')
  const entries = entriesOf(open.allowances)
  const save = async (set: Record<string, unknown>): Promise<Result> => {
    const { data, error } = await supabaseAdmin.from('pos_timesheets').update({ ...set, updated_at: at }).eq('id', open.id).eq('business_id', who.business_id).is('clock_out', null).select(COLS)
    if (error) return no(error.message, 500)
    const row = ((data ?? []) as ClockRow[])[0]
    return row ? { ok: true, row } : no('This shift has already been finished.')
  }
  if (a.action === 'break_start') return state === 'working' ? save({ allowances: [...entries, { type: 'break', start: at, end: null }, ...extra] }) : no(state === 'on_break' ? 'You are already on a break.' : 'Add your finish time for the last shift first.')
  const closed = (end: string) => entries.map(e => (e.type === 'break' && !(e as BreakEntry).end ? { ...e, end } : e))
  if (a.action === 'break_end') {
    if (state !== 'on_break') return no('You are not on a break.')
    const next = closed(at)
    return save({ allowances: [...next, ...extra], break_minutes: breakMinutes(next, at) + typedMinutes(open) })
  }
  let out = at
  if (a.action === 'missed_out') {
    if (state !== 'missed_out') return no('This shift is still going. Use Clock out.')
    const typed = shiftInstant(a.finished_at, tz)
    if (Number.isNaN(typed.getTime())) return no('That time could not be read.', 400)
    out = typed.toISOString()
    if (out <= open.clock_in || Date.parse(out) - Date.parse(open.clock_in) > LONGEST_SHIFT_HOURS * 3600_000 || out > at) return no('That finish time does not fit this shift. Check the day and time.', 400)
  } else if (state === 'missed_out') return no('This shift started too long ago. Tell us when you finished.')
  let next = closed(out).filter(e => e.type !== 'break' || (e as BreakEntry).start < out)
  const typedBreak = Math.round(Number(a.break_minutes) || 0)
  if (typedBreak < 0 || typedBreak > 180) return no('Enter a break between 0 and 180 minutes.', 400)
  const byManager = typedMinutes(open), mins = breaksOf(next).length ? breakMinutes(next, out) + byManager : Math.max(typedBreak, byManager)
  if (a.action === 'missed_out') next = [...next, { type: 'finish_entered_later', at }]
  const hours = computeHours(open.clock_in, out, mins)
  // Hours × the rate on file, the same contract every other clock-out has: payroll applies the award to it once.
  return save({ clock_out: out, allowances: [...next, ...extra], break_minutes: mins, hours_worked: hours, total_pay_cents: Math.round(hours * (Number(open.pay_rate_cents) || 0)), status: 'pending' })
}
