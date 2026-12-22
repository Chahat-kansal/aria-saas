/**
 * TEAM-1 — a leave balance is a figure somebody real gave us, less approved leave since. Nothing else.
 *
 * Opening the Balances tab used to write 20 days of annual and 10 of sick leave for every non-casual, whatever their start
 * date, and approved leave never came off. Now: the owner types today's balance (from the last payslip or the accountant);
 * Aria takes approved leave off it. Leave earned since is not guessed: the date the figure was set is shown beside it.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'

export interface LeaveBalance { staff_member_id: string; leave_type: string; opening_balance_days: number; accrued_days: number; adjusted_days: number; taken_days: number; remaining_days: number; as_at: string }
interface StoredBalance { staff_member_id: string; leave_type: string; year: number; opening_balance_days: number | string | null; accrued_days: number | string | null; adjusted_days: number | string | null; taken_days: number | string | null; created_at: string }
export interface LeaveTaken { staff_id: string; leave_type: string; start_date: string; days_taken: number | string | null }

const n = (v: unknown) => Number(v) || 0
/** Sick and personal/carer's leave are one entitlement. */
const pool = (t: string) => (t === 'personal' ? 'sick' : t)

export function balancesFrom(stored: StoredBalance[], approved: LeaveTaken[]): LeaveBalance[] {
  const latest = new Map<string, StoredBalance>()
  for (const b of stored) {
    const k = b.staff_member_id + pool(b.leave_type), prev = latest.get(k)
    if (!prev || b.created_at > prev.created_at) latest.set(k, b)
  }
  return [...latest.values()].map(b => {
    const asAt = b.created_at.slice(0, 10)
    // Negative rows are the old accrual job's credits, not days away.
    const since = approved.filter(l => l.staff_id === b.staff_member_id && pool(l.leave_type) === pool(b.leave_type) && l.start_date >= asAt && n(l.days_taken) > 0).reduce((s, l) => s + n(l.days_taken), 0)
    const taken = n(b.taken_days) + since, had = n(b.opening_balance_days) + n(b.accrued_days) + n(b.adjusted_days)
    return { staff_member_id: b.staff_member_id, leave_type: pool(b.leave_type), opening_balance_days: n(b.opening_balance_days), accrued_days: +had.toFixed(1), adjusted_days: n(b.adjusted_days), taken_days: +taken.toFixed(1), remaining_days: +(had - taken).toFixed(1), as_at: asAt }
  })
}

export async function loadLeaveBalances(businessId: string, staffId?: string): Promise<LeaveBalance[]> {
  let b = supabaseAdmin.from('staff_leave_balances').select('staff_member_id,leave_type,year,opening_balance_days,accrued_days,adjusted_days,taken_days,created_at').eq('business_id', businessId)
  let l = supabaseAdmin.from('staff_leave').select('staff_id,leave_type,start_date,days_taken').eq('business_id', businessId).eq('status', 'approved')
  if (staffId) { b = b.eq('staff_member_id', staffId); l = l.eq('staff_id', staffId) }
  const [bq, lq] = await Promise.all([b, l])
  if (bq.error) throw new Error('staff_leave_balances read failed: ' + bq.error.message)
  if (lq.error) throw new Error('staff_leave read failed: ' + lq.error.message)
  return balancesFrom((bq.data ?? []) as StoredBalance[], (lq.data ?? []) as LeaveTaken[])
}

/** The owner's figure, as at today. Replaces what was there for that person and type. */
export async function setLeaveBalance(businessId: string, staffId: string, leaveType: 'annual' | 'sick', days: number, now = new Date()): Promise<{ error?: string }> {
  const at = now.toISOString()
  const { error } = await supabaseAdmin.from('staff_leave_balances').upsert(
    { business_id: businessId, staff_member_id: staffId, year: now.getUTCFullYear(), leave_type: leaveType, opening_balance_days: days, accrued_days: 0, taken_days: 0, adjusted_days: 0, created_at: at, updated_at: at },
    { onConflict: 'staff_member_id,year,leave_type' },
  )
  return error ? { error: error.message } : {}
}
