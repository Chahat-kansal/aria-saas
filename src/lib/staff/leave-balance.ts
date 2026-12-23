/**
 * TEAM-1 — a leave balance is a figure somebody real gave us, less approved leave since. Nothing else.
 *
 * Opening the Balances tab used to write 20 days of annual and 10 of sick leave for every non-casual, whatever their start
 * date, and approved leave never came off. Now: the owner types today's balance (from the last payslip or the accountant);
 * Aria takes approved leave off it. Leave earned since is not guessed: the date the figure was set is shown beside it.
 *
 * TEAM-3 — leave now builds up by itself. From the date the owner's figure counts from, Aria adds what the National Employment
 * Standards give for the ordinary hours since (leave-accrual.ts, read on fairwork.gov.au 23 Dec 2026), worked out fresh on every
 * read so it is never stale; the nightly job keeps the same number in accrued_days. `accrued_days` on the returned row is still
 * "what they have had": the owner's figure plus what built up plus adjustments.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { accrualsFor, baseRateCents, dayHoursOf, accrualPerson, nameOf, type AccrualSet, type BuiltUp } from './leave-accrual-load'
import { leaveLiability, type Accrual, type Liability } from './leave-accrual'

export interface LeaveBalance {
  staff_member_id: string; leave_type: string; opening_balance_days: number; accrued_days: number; adjusted_days: number; taken_days: number; remaining_days: number; as_at: string
  /** TEAM-3 — leave built up since `as_at`. Days are null when the person's usual day length is not set (hours are still shown). */
  built_up_days?: number | null; built_up_hours?: number | null; accrual_note?: string | null
}
interface StoredBalance { id?: string; staff_member_id: string; leave_type: string; year: number; opening_balance_days: number | string | null; accrued_days: number | string | null; adjusted_days: number | string | null; taken_days: number | string | null; created_at: string; updated_at?: string | null }
export interface LeaveTaken { staff_id: string; leave_type: string; start_date: string; days_taken: number | string | null }

const n = (v: unknown) => Number(v) || 0
/** Sick and personal/carer's leave are one entitlement. */
const pool = (t: string) => (t === 'personal' ? 'sick' : t)

const stamp = (b: StoredBalance) => b.updated_at ?? b.created_at
/** One row per person and kind: the one the owner (or the job, on that same row) touched last. */
export function latestBalances<T extends StoredBalance>(stored: T[]): T[] {
  const latest = new Map<string, T>()
  for (const b of stored) {
    const k = b.staff_member_id + pool(b.leave_type), prev = latest.get(k)
    if (!prev || stamp(b) > stamp(prev)) latest.set(k, b)
  }
  return [...latest.values()]
}

export function balancesFrom(stored: StoredBalance[], approved: LeaveTaken[], builtUp?: Map<string, Pick<BuiltUp, 'days' | 'hours'> & { accrual?: Pick<Accrual, 'reason' | 'notes'> }>): LeaveBalance[] {
  return latestBalances(stored).map(b => {
    const asAt = b.created_at.slice(0, 10), live = builtUp?.get(b.staff_member_id + pool(b.leave_type))
    // Negative rows are the old accrual job's credits, not days away.
    const since = approved.filter(l => l.staff_id === b.staff_member_id && pool(l.leave_type) === pool(b.leave_type) && l.start_date >= asAt && n(l.days_taken) > 0).reduce((s, l) => s + n(l.days_taken), 0)
    // TEAM-3 — a fresh figure replaces the stored one; without a day length the hours are shown and the stored days stand.
    const built = live && live.days != null ? live.days : n(b.accrued_days)
    const taken = n(b.taken_days) + since, had = n(b.opening_balance_days) + built + n(b.adjusted_days)
    const row: LeaveBalance = { staff_member_id: b.staff_member_id, leave_type: pool(b.leave_type), opening_balance_days: n(b.opening_balance_days), accrued_days: +had.toFixed(2), adjusted_days: n(b.adjusted_days), taken_days: +taken.toFixed(2), remaining_days: +(had - taken).toFixed(2), as_at: asAt }
    return live ? { ...row, built_up_days: live.days, built_up_hours: live.hours, accrual_note: live.accrual?.reason ?? live.accrual?.notes?.[0] ?? null } : row
  })
}

const COLS = 'id,staff_member_id,leave_type,year,opening_balance_days,accrued_days,adjusted_days,taken_days,created_at,updated_at'
async function readStored(businessId: string, staffId?: string): Promise<{ stored: StoredBalance[]; approved: LeaveTaken[] }> {
  let b = supabaseAdmin.from('staff_leave_balances').select(COLS).eq('business_id', businessId)
  let l = supabaseAdmin.from('staff_leave').select('staff_id,leave_type,start_date,days_taken').eq('business_id', businessId).eq('status', 'approved')
  if (staffId) { b = b.eq('staff_member_id', staffId); l = l.eq('staff_id', staffId) }
  const [bq, lq] = await Promise.all([b, l])
  if (bq.error) throw new Error('staff_leave_balances read failed: ' + bq.error.message)
  if (lq.error) throw new Error('staff_leave read failed: ' + lq.error.message)
  return { stored: (bq.data ?? []) as StoredBalance[], approved: (lq.data ?? []) as LeaveTaken[] }
}
const asLatest = (stored: StoredBalance[]) => latestBalances(stored).map(b => ({ staff_member_id: b.staff_member_id, leave_type: b.leave_type, as_at: b.created_at.slice(0, 10) }))

export async function loadLeaveBalances(businessId: string, staffId?: string, now = new Date()): Promise<LeaveBalance[]> {
  const { stored, approved } = await readStored(businessId, staffId)
  if (!stored.length) return []
  return balancesFrom(stored, approved, (await accrualsFor(businessId, asLatest(stored), now)).byKey)
}

export interface LeaveOverview { balances: LeaveBalance[]; working: Record<string, Accrual>; liability: Liability; set: AccrualSet }
/** The owner's view: balances, the working behind each (keyed staff id + kind), and what unused annual leave would cost today. */
export async function loadLeaveOverview(businessId: string, now = new Date()): Promise<LeaveOverview> {
  const { stored, approved } = await readStored(businessId)
  const set = await accrualsFor(businessId, asLatest(stored), now)
  const balances = balancesFrom(stored, approved, set.byKey)
  const working: Record<string, Accrual> = {}
  for (const [k, v] of set.byKey) working[k] = v.accrual
  const liability = leaveLiability(balances.filter(b => b.leave_type === 'annual').flatMap(b => {
    const p = set.people.get(b.staff_member_id)
    return p ? [{ staff_member_id: p.id, name: nameOf(p), remaining_days: b.remaining_days, day_hours: dayHoursOf(accrualPerson(p)), rate_cents: baseRateCents(p) }] : []
  }))
  return { balances, working, liability, set }
}

/**
 * The owner's figure, counting from `asAt` (a venue date; today when not given). Replaces what was there for that person and kind.
 * Leave builds up, and approved leave comes off, from that date on.
 */
export async function setLeaveBalance(businessId: string, staffId: string, leaveType: 'annual' | 'sick', days: number, now = new Date(), asAt?: string): Promise<{ error?: string }> {
  const at = asAt ? `${asAt}T00:00:00.000Z` : now.toISOString()
  const { error } = await supabaseAdmin.from('staff_leave_balances').upsert(
    { business_id: businessId, staff_member_id: staffId, year: Number(at.slice(0, 4)), leave_type: leaveType, opening_balance_days: days, accrued_days: 0, taken_days: 0, adjusted_days: 0, created_at: at, updated_at: now.toISOString() },
    { onConflict: 'staff_member_id,year,leave_type' },
  )
  return error ? { error: error.message } : {}
}

export interface AccrualRun { updated: number; unchanged: number; skipped: Array<{ staff_member_id: string; leave_type: string; why: string }> }
/**
 * The nightly job: writes what has built up into accrued_days on each person's current row. It recomputes from the date the
 * figure counts from, so running it twice, or missing a night, changes nothing. It never touches the owner's figure.
 */
export async function runLeaveAccrual(businessId: string, now = new Date()): Promise<AccrualRun> {
  const { stored } = await readStored(businessId)
  const out: AccrualRun = { updated: 0, unchanged: 0, skipped: [] }
  if (!stored.length) return out
  const set = await accrualsFor(businessId, asLatest(stored), now)
  for (const b of latestBalances(stored)) {
    const live = set.byKey.get(b.staff_member_id + pool(b.leave_type))
    if (!live || live.days == null) { out.skipped.push({ staff_member_id: b.staff_member_id, leave_type: b.leave_type, why: live?.accrual.reason ?? live?.accrual.notes[0] ?? 'staff record not found' }); continue }
    if (Math.abs(n(b.accrued_days) - live.days) < 0.005) { out.unchanged++; continue }
    if (!b.id) { out.skipped.push({ staff_member_id: b.staff_member_id, leave_type: b.leave_type, why: 'row has no id' }); continue }
    const { error } = await supabaseAdmin.from('staff_leave_balances').update({ accrued_days: live.days, updated_at: now.toISOString() }).eq('id', b.id).eq('business_id', businessId)
    if (error) throw new Error('staff_leave_balances write failed: ' + error.message)
    out.updated++
  }
  return out
}
