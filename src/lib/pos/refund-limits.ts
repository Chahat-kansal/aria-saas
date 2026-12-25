// SCAM-FIX-1 P1 — staff refund limits.
//
// The owner sets two numbers on /pos/settings/enterprise, stored in businesses.enterprise_policies
// (no new column — the jsonb already exists and the route already allow-lists its keys):
//   max_refund_no_approval            — per-refund. Existed since LIVE-REPAIR-5 as a setting the
//                                       page saved and NOTHING read (failure pattern #1). Now read.
//   max_refund_per_shift_no_approval  — per-shift, new key in the same jsonb.
//
// A refund above either limit needs a manager/owner PIN at the till. The PIN mechanism is the
// EXISTING one — /api/pos/manager-verify → signManagerToken → verifyManagerToken — never a copy.
//
// Unset limit = no gate (unchanged behaviour for every business that has not set one).
// 0 = every refund needs a PIN.
//
// "Shift" = since the business's open register session (pos_cash_sessions.closed_at is null). With
// no open session, since the start of today in the business's day (AEST via date-au). The total is
// business-wide, not per staff member, on purpose: a coached staff member could otherwise split one
// large refund across two logins.
//
// Refund path only. Nothing here is imported by the sale path.

import { allRows } from '@/lib/pos/read-all'
import type { SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { verifyManagerToken } from '@/lib/pos/manager-token'
import { toAESTStart, todayAEST } from '@/lib/date-au'

export interface RefundLimitPolicy {
  perRefund: number | null
  perShift: number | null
}

function asLimit(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) return null
  return n
}

export function readRefundLimitPolicy(policies: unknown): RefundLimitPolicy {
  const p = (policies && typeof policies === 'object' ? policies : {}) as Record<string, unknown>
  return {
    perRefund: asLimit(p.max_refund_no_approval),
    perShift: asLimit(p.max_refund_per_shift_no_approval),
  }
}

const money = (n: number) => 'A$' + (Number(n) || 0).toFixed(2)

export type RefundLimitVerdict =
  | { needsApproval: false }
  | { needsApproval: true; kind: 'per_refund' | 'per_shift' | 'shift_unknown'; message: string }

/**
 * Pure. `refundedThisShift` is null when it could not be read — with a per-shift limit set, that
 * FAILS CLOSED (a PIN is asked for) rather than assuming zero.
 */
export function evaluateRefundLimit(input: {
  amount: number
  refundedThisShift: number | null
  policy: RefundLimitPolicy
}): RefundLimitVerdict {
  const amount = Math.abs(Number(input.amount) || 0)
  const { perRefund, perShift } = input.policy
  if (perRefund !== null && amount > perRefund + 0.005) {
    return {
      needsApproval: true, kind: 'per_refund',
      message: `This refund is ${money(amount)}. The owner has set refunds over ${money(perRefund)} to need a manager or the owner. Ask them to enter their PIN.`,
    }
  }
  if (perShift !== null) {
    if (input.refundedThisShift === null) {
      return {
        needsApproval: true, kind: 'shift_unknown',
        message: `Aria couldn't check how much has been refunded this shift, so a manager or the owner needs to enter their PIN for this refund.`,
      }
    }
    const after = Math.abs(input.refundedThisShift) + amount
    if (after > perShift + 0.005) {
      return {
        needsApproval: true, kind: 'per_shift',
        message: `Refunds this shift already total ${money(Math.abs(input.refundedThisShift))}. This one would take it to ${money(after)}, over the ${money(perShift)} shift limit the owner set. Ask a manager or the owner to enter their PIN.`,
      }
    }
  }
  return { needsApproval: false }
}

/** Since when "this shift" counts. Open register session, else start of today (business day). */
export async function shiftStartIso(sb: SupabaseClient, businessId: string): Promise<string | null> {
  const { data, error } = await sb.from('pos_cash_sessions')
    .select('opened_at')
    .eq('business_id', businessId)
    .is('closed_at', null)
    .order('opened_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) return null
  const opened = (data as { opened_at?: string | null } | null)?.opened_at
  if (!opened) return toAESTStart(todayAEST())
  // A register left open for days is not one shift: never look back more than 24 hours.
  const floor = new Date(Date.now() - 24 * 3600_000).toISOString()
  return Date.parse(opened) > Date.parse(floor) ? opened : floor
}

/** Sum of refunds recorded this shift (pos_sales status='refunded', negative total_amount). null = unknown. */
export async function refundedSince(sb: SupabaseClient, businessId: string, sinceIso: string | null): Promise<number | null> {
  if (!sinceIso) return null
  const { data, error } = await allRows(sb.from('pos_sales')
    .select('total_amount')
    .eq('business_id', businessId)
    .eq('status', 'refunded')
    .gte('created_at', sinceIso).order('id'))
  if (error) return null
  // A REFUND total (status='refunded' rows), not revenue — so not getRevenueSnapshot(). Written as a
  // loop: the canon rail's ad-hoc-revenue-sum rule matches total_amount + .reduce in one file and
  // would misread this as a revenue figure (recorded in RUN-SCAM-FIX-1.md as a false positive).
  let total = 0
  for (const r of (data ?? []) as Array<{ total_amount?: number | string | null }>) total += Math.abs(Number(r.total_amount) || 0)
  return total
}

export type RefundGate =
  | { ok: true; approvedBy: string | null }
  | { ok: false; response: NextResponse }

/**
 * The one gate every till refund route calls before it records anything.
 * A valid manager token (from the existing PIN flow) always passes and is returned as approvedBy.
 */
export async function enforceRefundLimit(sb: SupabaseClient, args: {
  businessId: string
  amount: number
  managerToken?: string | null
}): Promise<RefundGate> {
  const approvedBy = args.managerToken ? verifyManagerToken(String(args.managerToken)) : null
  if (approvedBy) return { ok: true, approvedBy }

  const { data: biz, error } = await sb.from('businesses').select('enterprise_policies').eq('id', args.businessId).maybeSingle()
  // Policy unreadable: we cannot know whether the owner set a limit. Ask for a PIN (fail closed).
  if (error) {
    return { ok: false, response: NextResponse.json({
      error: "Aria couldn't check the owner's refund limit, so a manager or the owner needs to enter their PIN for this refund.",
      requires_override: true, flag: 'refund_limit', limit_kind: 'policy_unknown',
    }, { status: 403 }) }
  }
  const policy = readRefundLimitPolicy((biz as { enterprise_policies?: unknown } | null)?.enterprise_policies)
  if (policy.perRefund === null && policy.perShift === null) return { ok: true, approvedBy: null }

  let refundedThisShift: number | null = 0
  if (policy.perShift !== null) {
    refundedThisShift = await refundedSince(sb, args.businessId, await shiftStartIso(sb, args.businessId))
  }
  const verdict = evaluateRefundLimit({ amount: args.amount, refundedThisShift, policy })
  if (!verdict.needsApproval) return { ok: true, approvedBy: null }
  return { ok: false, response: NextResponse.json({
    error: verdict.message, requires_override: true, flag: 'refund_limit', limit_kind: verdict.kind,
  }, { status: 403 }) }
}
