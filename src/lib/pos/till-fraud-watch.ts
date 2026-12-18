import type { FigureReceipt } from '@/lib/aria/figure-receipt'
import { toAESTWallClock } from '@/lib/date-au'

// SCAM-1 — TILL FRAUD WATCH. WATCH AND WARN ONLY.
//
// Reads what the till already recorded for one trading day and names the patterns that loss-
// prevention practice treats as worth a second look: a refund with no sale behind it, a refund
// rung up when the shop was shut, one person doing most of the refunds, and a sale voided after
// money was taken for it. It never blocks a refund, never reverses anything, never contacts a
// staff member. The only output is ONE owner card per day through createDecision (the runner).
//
// Pure: no I/O here. The runner (till-fraud-watch-run.ts) loads rows and passes them in, so the
// same rules run in the cron and in the test.
//
// ⚠ WORDING: a flag is "worth a look", never an accusation. Every pattern here has innocent
// explanations (a customer without a receipt, a manager closing late, the only person on shift).
// The card says so.
//
// ⚠ CARD TESTING (many small declined card attempts) CANNOT BE CHECKED: nothing in this repo
// records a declined attempt — pos_sale_payments holds only tenders that succeeded, and no route
// or webhook writes a decline anywhere (grep "declin" over api/pos, lib/pos, webhooks: 0 hits,
// 19 Dec 2026). It is reported as `cannot_check`, never as "no card testing found".

export type TillFlagKind = 'refund_no_original' | 'refund_outside_hours' | 'refund_concentration' | 'void_after_payment'

export interface RefundRow {
  id: string
  created_at: string
  /** Dollars refunded, as a positive magnitude (the refund row stores a negative total).
   * Mapped at the runner boundary: this is money OUT, never revenue — revenue stays on getRevenueSnapshot. */
  refunded: number
  original_sale_id: string | null // return-engine link
  parent_sale_id: string | null // pos/sales/[id]/refund link
}

export interface VoidRow {
  id: string
  sale_number: string | null
  voided_at: string | null // last_edited_at, set by the void route
  paid_cents: number // sum of pos_sale_payments.amount_cents for this sale
}

export interface AuditRefundRow {
  staff_key: string | null // pos_user_id ?? performed_by
}

export interface HoursRow {
  day_of_week: number // 0=Sun … 6=Sat (onboarding/provision convention)
  open_time: string | null
  close_time: string | null
  is_closed: boolean | null
}

export interface TillFlag {
  kind: TillFlagKind
  headline: string
  detail: string
  why: string
  count: number
  amount: number | null // dollars; null = not a money figure
  receipts: { count: FigureReceipt; amount?: FigureReceipt }
  refs: string[]
}

export interface TillWatchInput {
  day: string
  windowStart: string
  windowEnd: string // inclusive
  windowLabel: string
  computedAt: string
  tz: string
  refunds: RefundRow[]
  voids: VoidRow[]
  auditRefunds: AuditRefundRow[]
  hours: HoursRow[]
  staffNames: Record<string, string>
}

export interface TillWatchResult {
  flags: TillFlag[]
  cannot_check: Array<{ check: string; reason: string }>
  checked: { refunds: number; voids: number }
}

/** Minutes after close in which a refund is called "soon after close" rather than "while closed". */
export const SOON_AFTER_CLOSE_MIN = 60
/** One person's refunds are flagged at this many in a day AND this share of the day's refunds. */
export const CONCENTRATION_MIN_COUNT = 3
export const CONCENTRATION_MIN_SHARE = 0.6

const money = (n: number) => '$' + (Number(n) || 0).toFixed(2)

function toMinutes(t: string | null): number | null {
  if (!t) return null
  const m = /^(\d{1,2}):(\d{2})/.exec(t)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

export type HoursVerdict = 'open' | 'closed_day' | 'before_open' | 'soon_after_close' | 'after_close' | 'unknown'

/** Where an instant falls against the venue's trading hours, in the venue's own clock. */
export function hoursVerdict(iso: string, hours: HoursRow[], tz: string): HoursVerdict {
  if (hours.length === 0) return 'unknown'
  const wall = toAESTWallClock(iso, tz)
  if (!Number.isFinite(wall.getTime())) return 'unknown'
  const row = hours.find(h => h.day_of_week === wall.getUTCDay())
  if (!row) return 'unknown'
  if (row.is_closed) return 'closed_day'
  const open = toMinutes(row.open_time)
  const close = toMinutes(row.close_time)
  if (open == null || close == null) return 'unknown'
  const now = wall.getUTCHours() * 60 + wall.getUTCMinutes()
  if (close > open) {
    if (now >= open && now < close) return 'open'
    if (now >= close) return now - close < SOON_AFTER_CLOSE_MIN ? 'soon_after_close' : 'after_close'
    return 'before_open'
  }
  // Overnight trading (close past midnight): open when after opening OR before closing.
  if (now >= open || now < close) return 'open'
  return now - close < SOON_AFTER_CLOSE_MIN ? 'soon_after_close' : 'after_close'
}

export function detectTillFlags(input: TillWatchInput): TillWatchResult {
  const { refunds, voids, auditRefunds, hours, tz, windowLabel, computedAt } = input
  const flags: TillFlag[] = []
  const cannot_check: TillWatchResult['cannot_check'] = [{
    check: 'card_testing',
    reason: 'Declined card attempts are not recorded anywhere in Aria, so repeated small declines cannot be seen.',
  }]
  const rc = (source: string, kind: FigureReceipt['kind']): FigureReceipt => ({ source, window: windowLabel, computedAt, kind })
  const sum = (rows: Array<{ refunded: number }>) => rows.reduce((s, r) => s + (Number(r.refunded) || 0), 0)

  // 1 — refund with no sale behind it.
  const orphan = refunds.filter(r => !r.original_sale_id && !r.parent_sale_id)
  if (orphan.length > 0) {
    const src = 'pos_sales · status refunded, no original or parent sale'
    flags.push({
      kind: 'refund_no_original',
      headline: `${orphan.length} refund${orphan.length === 1 ? '' : 's'} with no sale behind ${orphan.length === 1 ? 'it' : 'them'}`,
      detail: `${money(sum(orphan))} refunded without being linked to any sale on this till.`,
      why: 'A refund that points at no sale cannot be checked against what was bought. Refunds without a receipt are the most common way money leaves a till, so every one is shown — most will be a customer without a receipt.',
      count: orphan.length,
      amount: sum(orphan),
      receipts: { count: rc(src, 'count'), amount: rc(src, 'money') },
      refs: orphan.map(r => r.id),
    })
  }

  // 2 — refund while the shop was shut or soon after close.
  if (refunds.length > 0) {
    if (hours.length === 0) {
      cannot_check.push({ check: 'refund_outside_hours', reason: 'Trading hours are not set, so refunds cannot be compared against them.' })
    } else {
      const verdicts = refunds.map(r => ({ r, v: hoursVerdict(r.created_at, hours, tz) }))
      const out = verdicts.filter(x => x.v !== 'open' && x.v !== 'unknown')
      if (out.length > 0) {
        const soon = out.filter(x => x.v === 'soon_after_close').length
        const src = 'pos_sales · status refunded, created outside business_hours'
        flags.push({
          kind: 'refund_outside_hours',
          headline: `${out.length} refund${out.length === 1 ? '' : 's'} outside trading hours`,
          detail: `${money(sum(out.map(x => x.r)))} refunded when the shop was not open${soon > 0 ? ` (${soon} within ${SOON_AFTER_CLOSE_MIN} min of closing)` : ''}.`,
          why: 'No customer is there to refund when the doors are shut. A refund just after close is often end-of-day tidying — and also the moment a till can be adjusted with nobody watching.',
          count: out.length,
          amount: sum(out.map(x => x.r)),
          receipts: { count: rc(src, 'count'), amount: rc(src, 'money') },
          refs: out.map(x => x.r.id),
        })
      }
    }
  }

  // 3 — one person doing most of the refunds.
  if (auditRefunds.length < refunds.length) {
    cannot_check.push({
      check: 'refund_staff',
      reason: `${refunds.length - auditRefunds.length} of ${refunds.length} refunds have no staff member recorded in the audit log, so who rang them up is unknown.`,
    })
  }
  const byStaff = new Map<string, number>()
  for (const a of auditRefunds) if (a.staff_key) byStaff.set(a.staff_key, (byStaff.get(a.staff_key) ?? 0) + 1)
  const attributed = Array.from(byStaff.values()).reduce((s, n) => s + n, 0)
  for (const [key, n] of Array.from(byStaff.entries())) {
    if (n >= CONCENTRATION_MIN_COUNT && attributed > 0 && n / attributed >= CONCENTRATION_MIN_SHARE) {
      const who = input.staffNames[key] ?? 'One staff member'
      flags.push({
        kind: 'refund_concentration',
        headline: `${who} rang up ${n} of ${attributed} refunds`,
        detail: `${Math.round((n / attributed) * 100)}% of the day's recorded refunds were done by one person.`,
        why: `Flagged at ${CONCENTRATION_MIN_COUNT}+ refunds in a day that are also ${Math.round(CONCENTRATION_MIN_SHARE * 100)}%+ of all refunds. If they were the only one on the till that explains it; if others were working too, it is worth a look.`,
        count: n,
        amount: null,
        receipts: { count: rc('pos_audit_log · action refund/return, by staff', 'count') },
        refs: [key],
      })
    }
  }

  // 4 — sale voided after money was taken for it.
  const paidVoids = voids.filter(v => v.paid_cents > 0)
  if (paidVoids.length > 0) {
    const paid = paidVoids.reduce((s, v) => s + v.paid_cents, 0) / 100
    const src = 'pos_sales · status voided, with pos_sale_payments rows'
    flags.push({
      kind: 'void_after_payment',
      headline: `${paidVoids.length} sale${paidVoids.length === 1 ? '' : 's'} voided after payment`,
      detail: `${money(paid)} had already been paid on ${paidVoids.length === 1 ? 'a sale' : 'sales'} that ${paidVoids.length === 1 ? 'was' : 'were'} then voided${paidVoids[0].sale_number ? ` (e.g. #${paidVoids[0].sale_number})` : ''}.`,
      why: 'A void erases a sale as if it never happened. If money was already taken, the customer should have been refunded instead — otherwise that payment is no longer in the day\'s takings.',
      count: paidVoids.length,
      amount: paid,
      receipts: { count: rc(src, 'count'), amount: rc(src, 'money') },
      refs: paidVoids.map(v => v.id),
    })
  }

  return { flags, cannot_check, checked: { refunds: refunds.length, voids: voids.length } }
}

export const TILL_WATCH_KIND = 'till_fraud_watch'

export interface TillWatchCard {
  title: string
  subtitle: string
  aria_reason: string
  priority: 'urgent' | 'important'
  payload: Record<string, unknown>
}

/** One owner card for the day, or null when nothing was flagged. */
export function buildTillWatchCard(day: string, result: TillWatchResult): TillWatchCard | null {
  if (result.flags.length === 0) return null
  const n = result.flags.length
  const urgent = result.flags.some(f => f.kind === 'void_after_payment' || f.kind === 'refund_no_original')
  return {
    title: `Till check: ${n} thing${n === 1 ? '' : 's'} worth a look from ${day}`,
    subtitle: result.flags.map(f => f.headline).join(' · '),
    aria_reason: result.flags.map(f => `${f.headline}. ${f.detail} Why: ${f.why}`).join('\n\n')
      + '\n\nThis is a heads-up, not an accusation — Aria has not blocked or changed anything.',
    priority: urgent ? 'urgent' : 'important',
    payload: {
      day,
      watch_only: true,
      flags: result.flags,
      cannot_check: result.cannot_check,
      checked: result.checked,
    },
  }
}
