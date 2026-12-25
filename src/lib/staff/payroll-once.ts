/**
 * TEAM-7 — hours are paid once. Server only.
 *
 * A pay run records the timesheets it pays in payroll_runs.line_items[].timesheet_ids (the same place early-pay-store.ts reads
 * "already paid" from). Nothing on a timesheet says it has been paid, and the database has no rule against two runs holding
 * the same timesheet, so the rule lives here and is asked three times: when a run is worked out, when it is saved, and when
 * it is approved. A run that is cancelled or rejected holds nothing.
 *
 * What this cannot do: two requests at the very same moment are caught by looking again AFTER the write and taking the
 * write back, not by the database. The database rule is drafted in docs/aria/ddl-pack/24_team7_pay.sql (not applied).
 */
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'

/** A run with one of these statuses pays nobody, so its timesheets are free to go in another run. */
export const DEAD_RUN_STATUSES = ['cancelled', 'rejected']
export const isLiveRun = (status: unknown): boolean => !DEAD_RUN_STATUSES.includes(String(status ?? '').trim().toLowerCase())
const isApproved = (status: unknown): boolean => String(status ?? '').trim().toLowerCase() === 'approved'

export interface RunRow { id: string; status: string; period_start: string; period_end: string; line_items: unknown }
export interface RunHold { run_id: string; status: string; period_start: string; period_end: string }
export interface LeftOutRun extends RunHold { timesheet_count: number; /** TEAM-7 job 3 — days of paid leave and regular pay items this run holds too. */ leave_days?: number; pay_items?: number }
/** `count` is timesheets. `leave_days` and `pay_items` (job 3) are the other two things a run pays once: a day of paid leave, and a per-pay allowance or deduction. */
export interface LeftOut { count: number; timesheet_ids: string[]; runs: LeftOutRun[]; leave_days?: number; pay_items?: number }

const YMD = /^\d{4}-\d{2}-\d{2}/

/**
 * Every pay run of this business whose dates touch these dates (two days of slack each side, for a venue whose timezone was
 * changed). A run only ever takes timesheets clocked in inside its own dates, so a run outside them cannot hold one of ours.
 * Dates that are not dates → every run is read. A failed read throws: a guess here pays someone twice.
 */
export async function runsAround(businessId: string, from: string, to: string): Promise<RunRow[]> {
  let q = supabaseAdmin.from('payroll_runs').select('id, status, period_start, period_end, line_items').eq('business_id', businessId)
  if (YMD.test(from) && YMD.test(to)) q = q.lte('period_start', addDaysYmd(to.slice(0, 10), 2)).gte('period_end', addDaysYmd(from.slice(0, 10), -2))
  const { data, error } = await allRows<RunRow>(q.order('id'))
  if (error) throw new Error('payroll_runs read failed: ' + error.message)
  return (data ?? []) as RunRow[]
}

const idsOf = (lineItems: unknown): string[] =>
  (Array.isArray(lineItems) ? lineItems : []).flatMap(l => { const t = (l as { timesheet_ids?: unknown } | null)?.timesheet_ids; return Array.isArray(t) ? t.map(String) : [] })

/** The timesheets a list of pay lines pays. */
export const timesheetIdsOf = (lineItems: unknown): string[] => [...new Set(idsOf(lineItems))]

/**
 * TEAM-7 job 3 — the same once-only rule for the two other things a second run over the same dates paid again:
 *   a day of paid leave        leave:<staff_leave id>:<date>            one key for each day paid
 *   a per-pay allowance or     item:<staff id>:<pay item id>:<date>     one key for each day of the run's own dates, so two
 *   deduction                                                          runs clash exactly when their dates share a day
 * A per-hour allowance has no key: it follows the hours, and the hours are already paid once.
 * A timesheet's key is its id, as before. A line saved before this change carries no leave or item ids, so it holds none.
 */
export const leaveKey = (leaveId: string, date: string) => `leave:${leaveId}:${date}`
export const itemKey = (staffId: string, itemId: string, date: string) => `item:${staffId}:${itemId}:${date}`
const MAX_RUN_DAYS = 400
export function datesBetween(from: string, to: string): string[] {
  if (!YMD.test(from) || !YMD.test(to)) return []
  const out: string[] = []
  for (let d = from.slice(0, 10), n = 0; d <= to.slice(0, 10) && n < MAX_RUN_DAYS; d = addDaysYmd(d, 1), n++) out.push(d)
  return out
}
type StoredLine = { staff_member_id?: string | null; leave_items?: Array<{ leave_id?: string; dates?: string[] }>; allowance_items?: Array<{ id?: string; per?: string }>; deduction_items?: Array<{ id?: string }> }
/** Everything a list of pay lines pays once: timesheets, days of leave, per-pay items over these dates. */
export function keysOf(lineItems: unknown, periodStart: string, periodEnd: string): string[] {
  const out = new Set(idsOf(lineItems)), days = datesBetween(String(periodStart), String(periodEnd))
  for (const raw of Array.isArray(lineItems) ? lineItems : []) {
    const l = (raw ?? {}) as StoredLine
    for (const v of l.leave_items ?? []) if (v?.leave_id) for (const d of v.dates ?? []) out.add(leaveKey(String(v.leave_id), String(d)))
    if (!l.staff_member_id) continue
    const items = [...(l.allowance_items ?? []).filter(a => a?.per === 'pay'), ...(l.deduction_items ?? [])].filter(i => i?.id)
    for (const i of items) for (const d of days) out.add(itemKey(String(l.staff_member_id), String(i.id), d))
  }
  return [...out]
}
const isLeave = (k: string) => k.startsWith('leave:'), isItem = (k: string) => k.startsWith('item:')
const itemOf = (k: string) => k.slice(0, k.lastIndexOf(':'))

/** Timesheet id → the run that holds it. An approved run wins over a draft, so the reason given is the stronger one. */
/** Job 8 — timesheets the database says are paid (payroll_run_id) that no run read above accounts for: the runs they name, by their real dates. */
export async function addMarked(businessId: string, held: Map<string, RunHold>, sheets: Array<{ id: unknown; payroll_run_id?: unknown }>): Promise<void> {
  const loose = sheets.filter(s => s.payroll_run_id && !held.has(String(s.id)))
  if (!loose.length) return
  const { data, error } = await supabaseAdmin.from('payroll_runs').select('id,status,period_start,period_end').eq('business_id', businessId).in('id', [...new Set(loose.map(s => String(s.payroll_run_id)))])
  if (error) throw new Error('payroll_runs read failed: ' + error.message)
  const runs = new Map(((data ?? []) as RunRow[]).map(r => [String(r.id), r]))
  for (const s of loose) { const r = runs.get(String(s.payroll_run_id)); held.set(String(s.id), { run_id: String(s.payroll_run_id), status: String(r?.status ?? 'approved'), period_start: String(r?.period_start ?? '').slice(0, 10), period_end: String(r?.period_end ?? '').slice(0, 10) }) }
}

export function heldBy(runs: RunRow[], opts: { exceptRunId?: string | null; approvedOnly?: boolean } = {}): Map<string, RunHold> {
  const out = new Map<string, RunHold>()
  for (const r of runs) {
    if (opts.exceptRunId && String(r.id) === String(opts.exceptRunId)) continue
    if (!isLiveRun(r.status) || (opts.approvedOnly && !isApproved(r.status))) continue
    const hold: RunHold = { run_id: String(r.id), status: String(r.status), period_start: String(r.period_start).slice(0, 10), period_end: String(r.period_end).slice(0, 10) }
    for (const id of keysOf(r.line_items, hold.period_start, hold.period_end)) if (!out.has(id) || (isApproved(r.status) && !isApproved(out.get(id)!.status))) out.set(id, hold)
  }
  return out
}

/** Which of these timesheets are held, grouped by the run that holds them. */
export function clashes(ids: string[], held: Map<string, RunHold>): LeftOut {
  const all = [...new Set(ids)].filter(id => held.has(id)), runs = new Map<string, LeftOutRun>()
  const hit = all.filter(k => !isLeave(k) && !isItem(k)), leave = all.filter(isLeave), items = new Map<string, string>()
  for (const k of all.filter(isItem)) if (!items.has(itemOf(k))) items.set(itemOf(k), k)
  const at = (k: string) => { const h = held.get(k)!; const r = runs.get(h.run_id) ?? { ...h, timesheet_count: 0 }; runs.set(h.run_id, r); return r }
  for (const id of hit) at(id).timesheet_count++
  for (const k of leave) { const r = at(k); r.leave_days = (r.leave_days ?? 0) + 1 }
  for (const k of items.values()) { const r = at(k); r.pay_items = (r.pay_items ?? 0) + 1 }
  return { count: hit.length, timesheet_ids: hit, runs: [...runs.values()], ...(leave.length ? { leave_days: leave.length } : {}), ...(items.size ? { pay_items: items.size } : {}) }
}
/** Is anything at all held: a timesheet, a day of leave or a pay item. */
export const anyLeftOut = (x: LeftOut): boolean => x.count + (x.leave_days ?? 0) + (x.pay_items ?? 0) > 0
export const NOTHING_LEFT_OUT: LeftOut = { count: 0, timesheet_ids: [], runs: [] }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const day = (ymd: string) => (YMD.test(ymd) ? `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1] ?? ''}`.trim() : ymd)
const runWords = (r: RunHold) => `the pay run for ${day(r.period_start)} to ${day(r.period_end)} (${isApproved(r.status) ? 'approved' : 'not approved yet'})`
const listRuns = (runs: RunHold[]) => runs.map(runWords).join(' and ')
const sheets = (n: number) => `${n} timesheet${n === 1 ? '' : 's'}`
/** "4 timesheets", "4 timesheets and 2 days of paid leave", … and how many things that is, for "was" or "were". */
function things(x: LeftOut): { words: string; n: number } {
  const parts = [x.count ? sheets(x.count) : '', x.leave_days ? `${x.leave_days} day${x.leave_days === 1 ? '' : 's'} of paid leave` : '', x.pay_items ? `${x.pay_items} regular allowance${x.pay_items === 1 ? '' : 's'} or deduction${x.pay_items === 1 ? '' : 's'}` : ''].filter(Boolean)
  return { words: parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? sheets(0), n: x.count + (x.leave_days ?? 0) + (x.pay_items ?? 0) }
}

/** Said when a run is worked out and some hours were left out of it. Empty when nothing was. */
export function leftOutWords(x: LeftOut): string {
  if (!anyLeftOut(x)) return ''
  const t = things(x)
  return `${t.words} ${t.n === 1 ? 'was' : 'were'} left out because ${t.n === 1 ? 'it is' : 'they are'} already in ${listRuns(x.runs)}. ${x.count === t.n ? 'Hours are' : 'Each is'} only paid once.`
}
/** Said when nothing is left to pay because every approved timesheet in the dates is already in a run. */
export function allLeftOutWords(x: LeftOut): string {
  const open = x.runs.some(r => !isApproved(r.status))
  return `No pay run was made: ${x.count ? 'every approved timesheet in these dates is' : `there are no approved timesheets left to pay in these dates, and ${things(x).words} ${things(x).n === 1 ? 'is' : 'are'}`} already in ${listRuns(x.runs)}. ${x.count ? 'Hours are' : 'Each is'} only paid once.${open ? ' To make it again, cancel the one that is not approved yet first.' : ''}`
}
/** Said when a worked-out run is refused at the moment of saving. */
export const saveRefusedWords = (x: LeftOut) => `This pay run was not saved: ${things(x).words} on it ${things(x).n === 1 ? 'is' : 'are'} already in ${listRuns(x.runs)}. ${x.count === things(x).n ? 'Hours are' : 'Each is'} only paid once. Make the pay run again.`
export const SAVE_RACE_WORDS = 'This pay run was not kept: another pay run for the same hours was being made at the same moment. Hours are only paid once. Make the pay run again.'
/** Said when a run is refused at the moment of approval. */
export const approveRefusedWords = (x: LeftOut) => `This pay run cannot be approved: ${things(x).words} on it ${things(x).n === 1 ? 'has' : 'have'} already been paid in ${listRuns(x.runs)}. ${x.count === things(x).n ? 'Hours are' : 'Each is'} only paid once. Cancel this one and make the pay run again.`

/** The timesheets among `ids` that another run of this business already holds. `approvedOnly` = only runs that have been approved. */
export async function alreadyInARun(businessId: string, from: string, to: string, ids: string[], opts: { exceptRunId?: string | null; approvedOnly?: boolean } = {}): Promise<LeftOut> {
  if (!ids.length) return NOTHING_LEFT_OUT
  return clashes(ids, heldBy(await runsAround(businessId, from, to), opts))
}
