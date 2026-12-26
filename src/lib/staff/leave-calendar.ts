/**
 * TEAM-3 — what an owner should know before saying yes to leave, each in one sentence. Pure.
 * A warning never refuses anything: the owner decides. Only dates are used; a reason somebody typed is never read here.
 */
import { blackoutsOn, type TeamRules } from './team-rules'

export interface CalLeave { id: string; staff_id: string; name: string; position: string | null; leave_type: string; start_date: string; end_date: string; status: string; days_taken?: number | null }
export interface CalShift { staff_member_id: string | null; start_time: string }
export interface LeaveCheck {
  rules: Pick<TeamRules, 'leave_blackouts'>
  /** Everyone else's pending or approved leave. */
  others: CalLeave[]
  /** Published rostered shifts (venue wall clock). */
  shifts: CalShift[]
  team_size: number
  /** Days left for this kind of leave, when a balance is set. */
  remaining_days?: number | null
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dm = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}`
export const spanWords = (from: string, to: string) => (from === to ? dm(from) : from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8, 10))} to ${dm(to)}` : `${dm(from)} to ${dm(to)}`)
const overlap = (a: { start_date: string; end_date: string }, b: { start_date: string; end_date: string }) => a.start_date <= b.end_date && a.end_date >= b.start_date
const later = (a: string, b: string) => (a > b ? a : b), earlier = (a: string, b: string) => (a < b ? a : b)
const nextDay = (ymd: string) => new Date(Date.parse(ymd + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10)

export function leaveWarnings(req: CalLeave, c: LeaveCheck): string[] {
  const out: string[] = []
  for (const b of blackoutsOn(c.rules, req.start_date, req.end_date)) out.push(`Falls in a time you blocked out for leave: ${b.reason || 'no reason given'} (${spanWords(b.from, b.to)}).`)
  const clashes = c.others.filter(o => o.id !== req.id && o.staff_id !== req.staff_id && (o.status === 'approved' || o.status === 'pending') && overlap(o, req))
  for (const o of clashes) {
    const when = spanWords(later(o.start_date, req.start_date), earlier(o.end_date, req.end_date))
    const same = req.position && o.position && req.position.trim().toLowerCase() === o.position.trim().toLowerCase()
    out.push(`${o.name} is ${o.status === 'approved' ? 'already off' : 'also asking to be off'} ${when}${same ? `. Both are ${req.position!.trim()}` : ''}.`)
  }
  if (c.team_size > 1 && clashes.length) {
    let worst = 0, day = req.start_date
    for (let d = req.start_date; d <= req.end_date; d = nextDay(d)) { const away = new Set(clashes.filter(o => o.start_date <= d && o.end_date >= d).map(o => o.staff_id)).size + 1; if (away > worst) { worst = away; day = d } }
    if (worst * 2 >= c.team_size) out.push(`That would leave ${c.team_size - worst} of ${c.team_size} people on ${dm(day)}.`)
  }
  const on = c.shifts.filter(s => s.staff_member_id === req.staff_id && s.start_time.slice(0, 10) >= req.start_date && s.start_time.slice(0, 10) <= req.end_date)
  if (on.length) out.push(`Already on the published roster for ${on.length} ${on.length === 1 ? 'shift' : 'shifts'} in this time (${on.slice(0, 3).map(s => dm(s.start_time.slice(0, 10))).join(', ')}${on.length > 3 ? ', and more' : ''}). ${on.length === 1 ? 'It' : 'They'} will need cover.`)
  const asked = +(Number(req.days_taken) || 0).toFixed(2)
  if (c.remaining_days != null && asked > 0 && asked > c.remaining_days + 1e-9) out.push(`Asks for ${asked} ${asked === 1 ? 'day' : 'days'}; ${Math.max(0, c.remaining_days)} ${c.remaining_days === 1 ? 'day is' : 'days are'} left.`)
  return out
}
