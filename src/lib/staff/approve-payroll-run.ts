import { supabaseAdmin } from '@/lib/supabase-admin'
import { claim, correctionIdsOf, release } from './payroll-claim'
import { alreadyInARun, anyLeftOut, approveRefusedWords, isLiveRun, keysOf, timesheetIdsOf } from './payroll-once'

// LIVE-REPAIR-4 B3 follow-up — the ONE place a payroll run becomes 'approved'.
//
// Two routes approve runs (POST /api/staff/payroll/approve and PATCH /api/staff/payroll/[id]).
// Approving used to add the run's gross/tax/super to every staff member's YTD each time, and the
// [id] route approved without touching YTD at all — so YTD depended on which button was used and
// how often. Both routes now call this: the status flip is a compare-and-set on the status the
// caller read, and YTD is added only by the request that won that flip. Exactly once.
//
// The YTD arithmetic is unchanged from the original /approve route.

export type PayrollLine = {
  staff_member_id: string | null
  gross_pay_cents: number
  tax_withheld_cents: number
  super_cents: number
}

export type ApproveResult =
  | { kind: 'approved' }
  | { kind: 'already_approved' }
  /** `status` set = refused for a reason the person can act on, not a fault. */
  | { kind: 'error'; message: string; status?: number }
  | { kind: 'ytd_failed'; staffIds: string[] }

export async function approvePayrollRunOnce(opts: {
  runId: string
  /** The status the caller just read. The flip only happens if the row still has it. */
  currentStatus: string
  lineItems: unknown
  /** Extra columns the calling route has always written alongside status (approved_by, …). */
  fields: Record<string, unknown>
}): Promise<ApproveResult> {
  if (opts.currentStatus === 'approved') return { kind: 'already_approved' }
  // TEAM-7 — a cancelled or rejected run pays nobody. Any status but 'approved' used to be approvable.
  if (!isLiveRun(opts.currentStatus)) return { kind: 'error', message: 'This pay run was cancelled, so it cannot be approved. Make the pay run again.', status: 409 }

  // TEAM-7 — hours are paid once. A run is made first and approved later; in between, another run holding the same
  // timesheets may have been approved. Asked here, before the flip, and again after it (two approvals at the same moment).
  // Job 3 — a line with paid leave or a per-pay item and no timesheets is checked too.
  const hasExtras = (Array.isArray(opts.lineItems) ? opts.lineItems : []).some(l => { const x = (l ?? {}) as { leave_items?: unknown[]; allowance_items?: unknown[]; deduction_items?: unknown[] }; return !!(x.leave_items?.length || x.allowance_items?.length || x.deduction_items?.length) })
  let paidElsewhere: (() => ReturnType<typeof alreadyInARun>) | null = null
  const sheetIds = timesheetIdsOf(opts.lineItems), fixIds = correctionIdsOf(opts.lineItems)
  let business: string | null = null
  /** Job 8 — takes this run's marks off again when it does not end up approved. */
  const letGo = async () => { if (business) { if (sheetIds.length) await release('pos_timesheets', business, opts.runId); if (fixIds.length) await release('pay_corrections', business, opts.runId) } }
  if (sheetIds.length || fixIds.length || hasExtras) {
    const { data: own, error: ownErr } = await supabaseAdmin.from('payroll_runs').select('business_id, period_start, period_end').eq('id', opts.runId).limit(1).maybeSingle()
    if (ownErr || !own) return { kind: 'error', message: ownErr?.message ?? 'Not found' }
    const o = own as { business_id: string; period_start: string; period_end: string }
    business = String(o.business_id)
    const keys = keysOf(opts.lineItems, String(o.period_start), String(o.period_end))
    paidElsewhere = () => alreadyInARun(String(o.business_id), String(o.period_start), String(o.period_end), keys, { exceptRunId: opts.runId, approvedOnly: true })
    const clash = await paidElsewhere()
    if (anyLeftOut(clash)) return { kind: 'error', message: approveRefusedWords(clash), status: 409 }
  }

  // TEAM-3 — early pay comes off only under an agreement that still stands at the moment of approval.
  if (Array.isArray(opts.lineItems) && (opts.lineItems as Array<{ early_pay?: unknown[] }>).some(l => l?.early_pay?.length)) {
    const { data: run, error: runErr } = await supabaseAdmin.from('payroll_runs').select('business_id').eq('id', opts.runId).limit(1).maybeSingle()
    if (runErr || !run) return { kind: 'error', message: runErr?.message ?? 'Not found' }
    const { earlyPayStillGood } = await import('./early-pay-store')
    const why = await earlyPayStillGood(String((run as { business_id: string }).business_id), opts.lineItems)
    if (why) return { kind: 'error', message: why, status: 409 }
  }

  // Job 8 — the database's own hold on "paid once": each timesheet and correction goes from unpaid to this run in one
  // statement that skips any already taken (payroll-claim.ts). Taken = refused, before anything says approved.
  if (business) {
    const why = (sheetIds.length ? await claim('pos_timesheets', business, opts.runId, sheetIds) : null) ?? (fixIds.length ? await claim('pay_corrections', business, opts.runId, fixIds) : null)
    if (why) { await letGo(); return { kind: 'error', message: why.words, status: why.status } }
  }

  const { data: flipped, error: flipErr } = await supabaseAdmin.from('payroll_runs')
    .update({ ...opts.fields, status: 'approved' })
    .eq('id', opts.runId).eq('status', opts.currentStatus)
    .select('id')
  if (flipErr) { await letGo(); return { kind: 'error', message: flipErr.message } }
  // Nothing flipped: approved by another request (release leaves its marks alone) or cancelled in between (marks come off).
  if (!flipped || flipped.length === 0) { await letGo(); return { kind: 'already_approved' } }

  // TEAM-7 — look again now that this run says approved. If another run holding the same hours was approved at the same
  // moment, this approval is taken back before any year-to-date is added. Both may be taken back; neither pays twice.
  if (paidElsewhere) {
    const clash = await paidElsewhere()
    if (anyLeftOut(clash)) {
      const { error: backErr } = await supabaseAdmin.from('payroll_runs').update({ status: opts.currentStatus, approved_by: null, approved_at: null })
        .eq('id', opts.runId).eq('status', 'approved')
      if (backErr) return { kind: 'error', message: `${approveRefusedWords(clash)} Aria could not take this approval back (${backErr.message}), so do not pay from this run.` }
      await letGo()
      return { kind: 'error', message: approveRefusedWords(clash), status: 409 }
    }
  }

  const lines = (opts.lineItems ?? []) as PayrollLine[]
  const failed: string[] = []
  for (const line of lines) {
    if (!line.staff_member_id) continue
    const { data: sm, error: smErr } = await supabaseAdmin.from('staff_members')
      .select('ytd_gross_cents, ytd_tax_cents, ytd_super_cents')
      .eq('id', line.staff_member_id).maybeSingle()
    if (smErr) { failed.push(line.staff_member_id); continue }

    const { error: ytdErr } = await supabaseAdmin.from('staff_members').update({
      ytd_gross_cents: (Number(sm?.ytd_gross_cents) || 0) + line.gross_pay_cents,
      ytd_tax_cents: (Number(sm?.ytd_tax_cents) || 0) + line.tax_withheld_cents,
      ytd_super_cents: (Number(sm?.ytd_super_cents) || 0) + line.super_cents,
    }).eq('id', line.staff_member_id)
    if (ytdErr) failed.push(line.staff_member_id)
  }
  return failed.length > 0 ? { kind: 'ytd_failed', staffIds: failed } : { kind: 'approved' }
}
