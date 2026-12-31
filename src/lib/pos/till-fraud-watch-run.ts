import { allRows, allRowsFor } from '@/lib/pos/read-all'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createDecision } from '@/lib/decisions/createDecision'
import { addDaysYmd, todayAEST, toAESTStart, toAESTEnd } from '@/lib/date-au'
import { formatWindow } from '@/lib/aria/figure-receipt'
import {
  buildTillWatchCard, detectTillFlags, TILL_WATCH_KIND,
  type AuditRefundRow, type HoursRow, type RefundRow, type TillWatchResult, type VoidRow,
} from './till-fraud-watch'

// SCAM-1 — the runner. READ ONLY except ONE pending aria_autopilot_actions row via createDecision
// when something is flagged. Never touches a sale, a refund, a payment or a staff record. Rides the
// existing daily reconciliation cron (dispatch h20) — never the sale path. No LLM call (RULE 11).

export interface TillWatchRun {
  day: string
  result: TillWatchResult
  proposed: boolean
  decisionId: string | null
  skipped?: 'already_raised' | 'nothing_to_raise'
}

export async function runTillFraudWatch(sb: SupabaseClient, businessId: string, tz: string, day?: string): Promise<TillWatchRun> {
  const d = day ?? addDaysYmd(todayAEST(tz), -1)
  const start = toAESTStart(d, tz)
  const end = toAESTEnd(d, tz)
  const computedAt = new Date().toISOString()

  const { data: refundRows, error: rErr } = await allRows(sb.from('pos_sales')
    .select('id, created_at, total_amount, original_sale_id, parent_sale_id')
    .eq('business_id', businessId).eq('status', 'refunded')
    .gte('created_at', start).lte('created_at', end).order('id'))
  if (rErr) throw new Error('[till-watch] refunds read failed: ' + rErr.message)

  // A void's instant is last_edited_at — but only pos/sales/[id]/void sets it. Other void writers
  // (splits, sales/[id], sales-history) leave it null: both live paid voids for Sip on 19 Dec 2026
  // had last_edited_at null. Those fall back to created_at, so they are not silently skipped.
  const { data: voidRows, error: vErr } = await allRows(sb.from('pos_sales')
    .select('id, sale_number, last_edited_at, created_at')
    .eq('business_id', businessId).eq('status', 'voided')
    .or(`and(last_edited_at.gte.${start},last_edited_at.lte.${end}),and(last_edited_at.is.null,created_at.gte.${start},created_at.lte.${end})`).order('id'))
  if (vErr) throw new Error('[till-watch] voids read failed: ' + vErr.message)

  const paidBySale = new Map<string, number>()
  const voidIds = (voidRows ?? []).map(v => v.id as string)
  if (voidIds.length > 0) {
    const { data: pays, error: pErr } = await allRowsFor(voidIds, some => sb.from('pos_sale_payments')
      .select('sale_id, amount_cents').in('sale_id', some).order('id'))
    if (pErr) throw new Error('[till-watch] payments read failed: ' + pErr.message)
    for (const p of pays ?? []) {
      const k = p.sale_id as string
      paidBySale.set(k, (paidBySale.get(k) ?? 0) + (Number(p.amount_cents) || 0))
    }
  }

  const { data: audit, error: aErr } = await allRows(sb.from('pos_audit_log')
    .select('pos_user_id, performed_by')
    .eq('business_id', businessId).in('action', ['refund', 'return'])
    .gte('created_at', start).lte('created_at', end).order('id'))
  if (aErr) throw new Error('[till-watch] audit read failed: ' + aErr.message)
  const auditRefunds: AuditRefundRow[] = (audit ?? []).map(a => ({ staff_key: (a.pos_user_id as string | null) ?? (a.performed_by as string | null) ?? null }))

  const { data: hours, error: hErr } = await sb.from('business_hours')
    .select('day_of_week, open_time, close_time, is_closed').eq('business_id', businessId)
  if (hErr) throw new Error('[till-watch] hours read failed: ' + hErr.message)

  const staffNames: Record<string, string> = {}
  const keys = Array.from(new Set(auditRefunds.map(a => a.staff_key).filter((k): k is string => !!k)))
  if (keys.length > 0) {
    const list = keys.join(',')
    const { data: users, error: uErr } = await sb.from('pos_users')
      .select('id, auth_user_id, name, display_name').eq('business_id', businessId)
      .or(`id.in.(${list}),auth_user_id.in.(${list})`).limit(500)
    if (uErr) throw new Error('[till-watch] staff read failed: ' + uErr.message)
    for (const u of users ?? []) {
      const nm = ((u.display_name as string | null) || (u.name as string | null) || '').trim()
      if (!nm) continue
      if (u.id) staffNames[u.id as string] = nm
      if (u.auth_user_id) staffNames[u.auth_user_id as string] = nm
    }
  }

  const result = detectTillFlags({
    day: d, windowStart: start, windowEnd: end,
    windowLabel: formatWindow(start, end, { tz }) ?? d,
    computedAt, tz,
    refunds: (refundRows ?? []).map((r): RefundRow => ({
      id: r.id as string, created_at: r.created_at as string,
      refunded: Math.abs(Number(r.total_amount) || 0),
      original_sale_id: (r.original_sale_id as string | null) ?? null,
      parent_sale_id: (r.parent_sale_id as string | null) ?? null,
    })),
    voids: (voidRows ?? []).map(v => ({
      id: v.id as string, sale_number: (v.sale_number as string | null) ?? null,
      voided_at: (v.last_edited_at as string | null) ?? (v.created_at as string | null) ?? null,
      paid_cents: paidBySale.get(v.id as string) ?? 0,
    })) as VoidRow[],
    auditRefunds,
    hours: (hours ?? []) as HoursRow[],
    staffNames,
  })

  const card = buildTillWatchCard(d, result)
  if (!card) return { day: d, result, proposed: false, decisionId: null, skipped: 'nothing_to_raise' }

  // Dedupe: one card per business per day, whatever its status (a dismissed card stays dismissed).
  const { data: existing, error: exErr } = await sb.from('aria_autopilot_actions').select('id')
    .eq('business_id', businessId).eq('kind', TILL_WATCH_KIND).eq('action_data->>day', d).limit(1)
  if (exErr) throw new Error('[till-watch] dedupe read failed: ' + exErr.message)
  if (existing && existing.length > 0) return { day: d, result, proposed: false, decisionId: null, skipped: 'already_raised' }

  const decisionId = await createDecision({
    business_id: businessId,
    domain: 'money',
    kind: TILL_WATCH_KIND,
    title: card.title,
    subtitle: card.subtitle,
    payload: card.payload,
    aria_reason: card.aria_reason,
    priority: card.priority,
    category: 'security',
    agent_type: 'till_fraud_watch',
  })
  return { day: d, result, proposed: decisionId != null, decisionId }
}
