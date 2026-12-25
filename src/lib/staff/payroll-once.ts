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
export interface LeftOutRun extends RunHold { timesheet_count: number }
export interface LeftOut { count: number; timesheet_ids: string[]; runs: LeftOutRun[] }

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

/** Timesheet id → the run that holds it. An approved run wins over a draft, so the reason given is the stronger one. */
export function heldBy(runs: RunRow[], opts: { exceptRunId?: string | null; approvedOnly?: boolean } = {}): Map<string, RunHold> {
  const out = new Map<string, RunHold>()
  for (const r of runs) {
    if (opts.exceptRunId && String(r.id) === String(opts.exceptRunId)) continue
    if (!isLiveRun(r.status) || (opts.approvedOnly && !isApproved(r.status))) continue
    const hold: RunHold = { run_id: String(r.id), status: String(r.status), period_start: String(r.period_start).slice(0, 10), period_end: String(r.period_end).slice(0, 10) }
    for (const id of idsOf(r.line_items)) if (!out.has(id) || (isApproved(r.status) && !isApproved(out.get(id)!.status))) out.set(id, hold)
  }
  return out
}

/** Which of these timesheets are held, grouped by the run that holds them. */
export function clashes(ids: string[], held: Map<string, RunHold>): LeftOut {
  const hit = [...new Set(ids)].filter(id => held.has(id)), runs = new Map<string, LeftOutRun>()
  for (const id of hit) { const h = held.get(id)!; const r = runs.get(h.run_id) ?? { ...h, timesheet_count: 0 }; r.timesheet_count++; runs.set(h.run_id, r) }
  return { count: hit.length, timesheet_ids: hit, runs: [...runs.values()] }
}
export const NOTHING_LEFT_OUT: LeftOut = { count: 0, timesheet_ids: [], runs: [] }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const day = (ymd: string) => (YMD.test(ymd) ? `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1] ?? ''}`.trim() : ymd)
const runWords = (r: RunHold) => `the pay run for ${day(r.period_start)} to ${day(r.period_end)} (${isApproved(r.status) ? 'approved' : 'not approved yet'})`
const listRuns = (runs: RunHold[]) => runs.map(runWords).join(' and ')
const sheets = (n: number) => `${n} timesheet${n === 1 ? '' : 's'}`

/** Said when a run is worked out and some hours were left out of it. Empty when nothing was. */
export function leftOutWords(x: LeftOut): string {
  if (!x.count) return ''
  return `${sheets(x.count)} ${x.count === 1 ? 'was' : 'were'} left out because ${x.count === 1 ? 'it is' : 'they are'} already in ${listRuns(x.runs)}. Hours are only paid once.`
}
/** Said when nothing is left to pay because every approved timesheet in the dates is already in a run. */
export function allLeftOutWords(x: LeftOut): string {
  const open = x.runs.some(r => !isApproved(r.status))
  return `No pay run was made: every approved timesheet in these dates is already in ${listRuns(x.runs)}. Hours are only paid once.${open ? ' To make it again, cancel the one that is not approved yet first.' : ''}`
}
/** Said when a worked-out run is refused at the moment of saving. */
export const saveRefusedWords = (x: LeftOut) => `This pay run was not saved: ${sheets(x.count)} on it ${x.count === 1 ? 'is' : 'are'} already in ${listRuns(x.runs)}. Hours are only paid once. Make the pay run again.`
export const SAVE_RACE_WORDS = 'This pay run was not kept: another pay run for the same hours was being made at the same moment. Hours are only paid once. Make the pay run again.'
/** Said when a run is refused at the moment of approval. */
export const approveRefusedWords = (x: LeftOut) => `This pay run cannot be approved: ${sheets(x.count)} on it ${x.count === 1 ? 'has' : 'have'} already been paid in ${listRuns(x.runs)}. Hours are only paid once. Cancel this one and make the pay run again.`

/** The timesheets among `ids` that another run of this business already holds. `approvedOnly` = only runs that have been approved. */
export async function alreadyInARun(businessId: string, from: string, to: string, ids: string[], opts: { exceptRunId?: string | null; approvedOnly?: boolean } = {}): Promise<LeftOut> {
  if (!ids.length) return NOTHING_LEFT_OUT
  return clashes(ids, heldBy(await runsAround(businessId, from, to), opts))
}
