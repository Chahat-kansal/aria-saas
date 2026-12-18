// PAY-SAFE-1 — payment hold on new/changed bank details + co-sign above a threshold.
// Founder-approved 19 Dec 2026: "Build every single thing end to end with precision and accuracy",
// including (1) hold payments to new or changed bank details until the owner logs a phone
// confirmation to a number already on file, and (2) a second approver co-signs payments above an
// owner-set threshold.
//
// THIS FILE IS THE PURE ENGINE. No database, no network, no clock except the `now` you pass in.
// The routes that read/write the PAY-SAFE tables call into it (docs/aria/DDL-PAY-SAFE-1.sql).
//
// RULES IT ENCODES — each one has a test that goes red if it is reverted:
//   • A line whose destination is not the payee's LATEST confirmed destination is HELD. New payee →
//     held. Changed details → held. Changed back to an older account → held (only the latest
//     confirmation counts, so a reverted account must be confirmed again).
//   • Nothing in here releases a hold. Release = a confirmation row, written only by the release
//     route after owner step-up AND a valid call-back log. `screenPaymentLines` only ever reads.
//   • No fingerprint key configured → every line with details is held (fail closed, never open).
//   • A call-back counts only if the number dialled is a number already on file for that payee.
//   • Co-sign: above the owner's threshold, a SECOND, DIFFERENT, designated approver must approve
//     the exact batch. The initiator cannot co-sign their own batch; one person approving twice is
//     one approval. An approval binds to a batch fingerprint — change a line and it no longer counts.
//
// PRIVACY: full BSB/account numbers never leave this module. Fingerprints are an HMAC (keyed), not
// a bare hash — an AU BSB+account is ~15 digits, which a bare SHA-256 would let anyone brute-force.

import { createHmac } from 'crypto'
import { mask } from '@/lib/inventory/supplier-payment-details'
import { toE164AU } from '@/lib/phone'

export type PayeeKind = 'staff' | 'supplier'

export interface Destination {
  bsb?: string | null
  account?: string | null
  accountName?: string | null
  payId?: string | null
}

export interface PaymentLine {
  payeeKind: PayeeKind
  /** staff_members.id or pos_suppliers.id. Null = the payee cannot be identified → held. */
  payeeId: string | null
  payeeName: string
  amountCents: number
  destination: Destination
}

/** One row of payment_destination_confirmations, as the engine needs it. */
export interface DestinationConfirmation {
  payeeKind: PayeeKind
  payeeId: string
  fingerprint: string
  outcome: 'confirmed' | 'denied'
  confirmedAt: string
}

export type HoldReason = 'new_destination' | 'changed_destination' | 'denied_on_callback' | 'unknown_payee' | 'cannot_verify'

export interface HeldLine extends PaymentLine {
  reason: HoldReason
  fingerprint: string | null
  /** Masked only: "BSB •••123 · account •••678". */
  masked: string
}

export interface ScreenResult {
  clear: Array<PaymentLine & { fingerprint: string }>
  held: HeldLine[]
  /** Lines with no usable bank details — the file writer already skips these; listed, never paid. */
  noDestination: PaymentLine[]
}

const digits = (s: string | null | undefined): string | null => {
  if (s == null) return null
  const d = String(s).replace(/\D+/g, '')
  return d.length ? d : null
}

/**
 * The canonical, format-independent identity of a destination. BSB+account when both are present
 * (6-digit BSB, account digits with leading zeros stripped so "0012345678" ≡ "12345678" — the ABA
 * writer zero-pads to 9 anyway); otherwise PayID. Null when neither is complete.
 * Account NAME is not part of identity: AU banks do not route on name.
 */
export function destinationKey(d: Destination): string | null {
  const bsb = digits(d.bsb)
  const acct = digits(d.account)
  if (bsb && acct && bsb.length === 6) {
    const a = acct.replace(/^0+/, '') || '0'
    return `bsb:${bsb}|acct:${a}`
  }
  const payId = d.payId == null ? null : String(d.payId).trim().toLowerCase().replace(/\s+/g, '')
  if (payId) return `payid:${payId}`
  return null
}

/** HMAC-SHA256 of the destination key. Null when there is no key or no complete destination. */
export function destinationFingerprint(d: Destination, secret: string | null | undefined): string | null {
  const k = destinationKey(d)
  if (!k || !secret) return null
  return createHmac('sha256', secret).update('pay-safe-1:' + k).digest('hex')
}

/** The server key for fingerprints. Null → callers must hold everything (fail closed). */
export function getFingerprintSecret(env: Record<string, string | undefined> = process.env): string | null {
  const s = env.PAY_SAFE_FINGERPRINT_KEY ?? env.ARIA_MASTER_ENCRYPTION_KEY
  return s && s.length >= 16 ? s : null
}

export function maskDestination(d: Destination): string {
  if (digits(d.bsb) && digits(d.account)) return `BSB ${mask('bsb', d.bsb)} · account ${mask('accountNumber', d.account)}`
  if (d.payId) return `PayID ${mask('payId', d.payId)}`
  return 'no bank details'
}

/** The latest confirmation per payee — the ONLY one that counts. Earlier ones are superseded. */
export function latestConfirmations(rows: DestinationConfirmation[]): Map<string, DestinationConfirmation> {
  const out = new Map<string, DestinationConfirmation>()
  for (const r of rows) {
    const key = `${r.payeeKind}:${r.payeeId}`
    const prev = out.get(key)
    if (!prev || Date.parse(r.confirmedAt) > Date.parse(prev.confirmedAt)) out.set(key, r)
  }
  return out
}

/**
 * Split payment lines into clear / held / no-destination. Read-only: it never releases anything.
 * `secret` null (no key configured) → every line with details is held as `cannot_verify`.
 */
export function screenPaymentLines(lines: PaymentLine[], confirmations: DestinationConfirmation[], secret: string | null): ScreenResult {
  const latest = latestConfirmations(confirmations)
  const out: ScreenResult = { clear: [], held: [], noDestination: [] }
  for (const line of lines) {
    if (!destinationKey(line.destination)) { out.noDestination.push(line); continue }
    const masked = maskDestination(line.destination)
    const fp = destinationFingerprint(line.destination, secret)
    if (!fp) { out.held.push({ ...line, reason: 'cannot_verify', fingerprint: null, masked }); continue }
    if (!line.payeeId) { out.held.push({ ...line, reason: 'unknown_payee', fingerprint: fp, masked }); continue }
    const last = latest.get(`${line.payeeKind}:${line.payeeId}`)
    if (!last) { out.held.push({ ...line, reason: 'new_destination', fingerprint: fp, masked }); continue }
    if (last.fingerprint !== fp) { out.held.push({ ...line, reason: 'changed_destination', fingerprint: fp, masked }); continue }
    if (last.outcome !== 'confirmed') { out.held.push({ ...line, reason: 'denied_on_callback', fingerprint: fp, masked }); continue }
    out.clear.push({ ...line, fingerprint: fp })
  }
  return out
}

export const HOLD_COPY: Record<HoldReason, string> = {
  new_destination: 'Held — confirm by phone. First payment to these bank details.',
  changed_destination: 'Held — confirm by phone. These bank details are different from the ones last confirmed.',
  denied_on_callback: 'Held — on the call-back these bank details were NOT confirmed. Do not pay them.',
  unknown_payee: 'Held — Aria cannot tell who this payment is for, so it cannot be checked.',
  cannot_verify: 'Held — Aria cannot check bank details right now (no security key is configured).',
}

// ── Call-back log ───────────────────────────────────────────────────────────────────────────────

export interface CallbackLog {
  /** Who answered — the person the owner spoke to. */
  spokeTo: string
  /** The number the owner dialled. */
  numberDialled: string
  /** When the call happened (ISO). */
  calledAt: string
  outcome: 'confirmed' | 'denied'
}

export type CallbackCheck =
  | { ok: true; numberE164: string; outcome: 'confirmed' | 'denied' }
  | { ok: false; reason: 'no_number_on_file' | 'number_not_on_file' | 'who_missing' | 'time_invalid' | 'call_too_old' | 'call_in_future' }

/** Call-backs older than this do not release a hold — the owner calls again. */
export const CALLBACK_MAX_AGE_MS = 72 * 3600_000
const FUTURE_SKEW_MS = 5 * 60_000

/**
 * A call-back is valid only to a number ALREADY on file for the payee (staff_members.mobile,
 * pos_suppliers.phone) — never a number printed on the bill or typed in alongside it.
 */
export function validateCallback(log: CallbackLog, numbersOnFile: Array<string | null | undefined>, now: Date): CallbackCheck {
  const onFile = numbersOnFile.map(n => toE164AU(n)).filter((n): n is string => !!n)
  if (!onFile.length) return { ok: false, reason: 'no_number_on_file' }
  const dialled = toE164AU(log.numberDialled)
  if (!dialled || !onFile.includes(dialled)) return { ok: false, reason: 'number_not_on_file' }
  if (!log.spokeTo || log.spokeTo.trim().length < 2) return { ok: false, reason: 'who_missing' }
  const t = Date.parse(log.calledAt)
  if (!Number.isFinite(t)) return { ok: false, reason: 'time_invalid' }
  if (t - now.getTime() > FUTURE_SKEW_MS) return { ok: false, reason: 'call_in_future' }
  if (now.getTime() - t > CALLBACK_MAX_AGE_MS) return { ok: false, reason: 'call_too_old' }
  if (log.outcome !== 'confirmed' && log.outcome !== 'denied') return { ok: false, reason: 'time_invalid' }
  return { ok: true, numberE164: dialled, outcome: log.outcome }
}

// ── Co-sign ─────────────────────────────────────────────────────────────────────────────────────

export interface CosignPolicy {
  /** Owner-set. Null = co-sign not configured. Batches strictly ABOVE this need a second approver. */
  thresholdCents: number | null
  /** auth user ids of designated approvers (active staff_members with a login). */
  approverUserIds: string[]
}

export interface Approval { userId: string; batchFingerprint: string }

export type CosignState =
  | { status: 'not_configured' }
  | { status: 'not_required' }
  | { status: 'no_eligible_approver' }
  | { status: 'needs_second' }
  | { status: 'satisfied'; cosignerUserId: string }

/** Fingerprint of exactly what will be paid. An approval binds to this; any change voids it. */
export function batchFingerprint(lines: Array<{ payeeKind: PayeeKind; payeeId: string | null; fingerprint: string; amountCents: number }>, subjectId: string): string {
  const rows = lines.map(l => `${l.payeeKind}:${l.payeeId ?? '-'}:${l.fingerprint}:${Math.round(l.amountCents)}`).sort()
  return createHmac('sha256', 'pay-safe-1-batch').update(subjectId + '\n' + rows.join('\n')).digest('hex')
}

export function evaluateCosign(input: {
  amountCents: number
  policy: CosignPolicy
  initiatorUserId: string
  batchFingerprint: string
  approvals: Approval[]
}): CosignState {
  const { amountCents, policy, initiatorUserId } = input
  if (policy.thresholdCents == null) return { status: 'not_configured' }
  if (!(amountCents > policy.thresholdCents)) return { status: 'not_required' }
  const eligible = new Set(policy.approverUserIds.filter(u => u && u !== initiatorUserId))
  if (!eligible.size) return { status: 'no_eligible_approver' }
  const second = input.approvals.find(a =>
    a.batchFingerprint === input.batchFingerprint && a.userId !== initiatorUserId && eligible.has(a.userId))
  return second ? { status: 'satisfied', cosignerUserId: second.userId } : { status: 'needs_second' }
}

// ── Adapter: payroll run line items → payment lines ─────────────────────────────────────────────

export interface PayrollLineLike {
  staff_member_id: string | null
  staff_name: string
  net_pay_cents: number
  bank_bsb: string | null
  bank_account: string | null
  bank_account_name: string | null
}

/** Screens exactly what generateABA would write: the run's snapshotted bank fields, net pay > 0. */
export function payrollToPaymentLines(lines: PayrollLineLike[]): PaymentLine[] {
  return lines.filter(l => (Number(l.net_pay_cents) || 0) > 0).map(l => ({
    payeeKind: 'staff' as const,
    payeeId: l.staff_member_id,
    payeeName: l.staff_name,
    amountCents: Number(l.net_pay_cents) || 0,
    destination: { bsb: l.bank_bsb, account: l.bank_account, accountName: l.bank_account_name },
  }))
}
