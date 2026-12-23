import { supabaseAdmin } from '@/lib/supabase-admin'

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

  // TEAM-3 — early pay comes off only under an agreement that still stands at the moment of approval.
  if (Array.isArray(opts.lineItems) && (opts.lineItems as Array<{ early_pay?: unknown[] }>).some(l => l?.early_pay?.length)) {
    const { data: run, error: runErr } = await supabaseAdmin.from('payroll_runs').select('business_id').eq('id', opts.runId).limit(1).maybeSingle()
    if (runErr || !run) return { kind: 'error', message: runErr?.message ?? 'Not found' }
    const { earlyPayStillGood } = await import('./early-pay-store')
    const why = await earlyPayStillGood(String((run as { business_id: string }).business_id), opts.lineItems)
    if (why) return { kind: 'error', message: why, status: 409 }
  }

  const { data: flipped, error: flipErr } = await supabaseAdmin.from('payroll_runs')
    .update({ ...opts.fields, status: 'approved' })
    .eq('id', opts.runId).eq('status', opts.currentStatus)
    .select('id')
  if (flipErr) return { kind: 'error', message: flipErr.message }
  if (!flipped || flipped.length === 0) return { kind: 'already_approved' }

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
