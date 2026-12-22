// MB2 INVOICE-VS-DOCK — P4 BANK-DETAIL CHANGE DETECTOR (flag only). Pure detector + card builder.
//
// If the payment details printed on a supplier's bill differ from the details last seen for that
// supplier, raise a HIGH-PRIORITY owner card. This is the classic invoice-redirection fraud shape:
// the card's job is to make the owner phone the supplier on a number they already have.
//
// FLAG ONLY. Payment flows are not touched: no payment export, bill status or Xero sync is held,
// blocked or edited. Holding a supplier out of payment exports is founder decision D4 — PARKED.
//
// PRIVACY: account numbers never leave this module in full. The card and its payload carry only
// the last 3 digits ("•••123"); full numbers are compared and discarded.
//
// ⚠ PARKED — WHERE "LAST SEEN" LIVES: no table stores a supplier's payment details today
// (supplier_invoices and pos_suppliers have no bank/BSB/PayID columns — information_schema,
// 19 Dec 2026). Persisting them is DDL, which is never written here (RULE 10a). Until a store
// exists, the caller supplies `lastSeen`; with none, the detector answers 'no_baseline' — it does
// NOT treat the first bill as "unchanged".

import { assessHost, domainOfEmail, FREE_MAIL_DOMAINS, normaliseHost, registrableDomain } from '@/lib/security/lookalike-domain'
import { PUBLIC_HOLIDAYS } from '@/lib/staff/award-rates'

export interface PaymentDetails {
  bsb?: string | null
  accountNumber?: string | null
  accountName?: string | null
  payId?: string | null
}

export type PaymentField = 'bsb' | 'accountNumber' | 'accountName' | 'payId'

export interface PaymentChange {
  status: 'changed' | 'unchanged' | 'no_baseline' | 'not_on_bill'
  changed: PaymentField[]
  /** Masked before → after for each changed field. */
  diff: Array<{ field: PaymentField; before: string; after: string }>
}

const LABEL: Record<PaymentField, string> = { bsb: 'BSB', accountNumber: 'account number', accountName: 'account name', payId: 'PayID' }

function digits(s: string | null | undefined): string | null {
  if (s == null) return null
  const d = String(s).replace(/\D+/g, '')
  return d.length ? d : null
}
function text(s: string | null | undefined): string | null {
  if (s == null) return null
  const t = String(s).toLowerCase().replace(/\s+/g, ' ').trim()
  return t.length ? t : null
}
function norm(field: PaymentField, v: string | null | undefined): string | null {
  return field === 'bsb' || field === 'accountNumber' ? digits(v) : text(v)
}

/** GAPS-1 — the same normaliser, for comparing by fingerprint (bill-checks.ts). */
export const normPaymentField = norm

/** Last 3 characters only. Never the whole value. */
export function mask(field: PaymentField, v: string | null | undefined): string {
  const n = norm(field, v)
  if (n == null) return 'not given'
  if (field === 'accountName') return String(v).trim()
  return '•••' + n.slice(-3)
}

const FIELDS: PaymentField[] = ['bsb', 'accountNumber', 'accountName', 'payId']

/** Compare the bill's details (`current`) with the supplier's last-seen details. */
export function detectPaymentDetailChange(current: PaymentDetails | null, lastSeen: PaymentDetails | null): PaymentChange {
  const cur = current ?? {}
  if (FIELDS.every(f => norm(f, cur[f]) == null)) return { status: 'not_on_bill', changed: [], diff: [] }
  if (!lastSeen || FIELDS.every(f => norm(f, lastSeen[f]) == null)) return { status: 'no_baseline', changed: [], diff: [] }
  const changed: PaymentField[] = []
  const diff: PaymentChange['diff'] = []
  for (const f of FIELDS) {
    const a = norm(f, lastSeen[f])
    const b = norm(f, cur[f])
    // A field missing on either side is not evidence of a change — only two different values are.
    if (a == null || b == null || a === b) continue
    changed.push(f)
    diff.push({ field: f, before: mask(f, lastSeen[f]), after: mask(f, cur[f]) })
  }
  return { status: changed.length ? 'changed' : 'unchanged', changed, diff }
}

export const PAYMENT_CHANGE_KIND = 'supplier_payment_details_changed'

// ── SCAM-QW5 (19 Dec 2026) — extra signals around a bank-detail change. FLAG ONLY, like the card. ──
//
// Each signal is 'flag' | 'clear' | 'unknown'. Unknown is reported as unknown — never as clear —
// whenever the input it needs was not supplied (GROUNDING-TEETH). Sources for each shape: the
// research report "Scam protection for Aria owners" (CommBank payment-redirection guidance; AFP /
// Scamwatch Dec 2026 on Friday-afternoon / pre-holiday timing).
//   • lookalike_sender   — the bill's sender domain imitates the supplier's known email domain
//   • reply_to_mismatch  — replies would go to a different domain than the one that sent it
//   • off_pattern_amount — first-ever bill from this supplier is large, or ≥3× their usual bill
//   • risky_timing       — sent Friday afternoon, on a weekend, or on/the day before a public holiday
// Thresholds are documented defaults, not measured per-business figures.


export const FIRST_BILL_LARGE_DOLLARS = 2000
export const OFF_PATTERN_MULTIPLE = 3

export type SignalState = 'flag' | 'clear' | 'unknown'
export type BankChangeSignalId = 'lookalike_sender' | 'reply_to_mismatch' | 'off_pattern_amount' | 'risky_timing'

export interface BankChangeSignal { id: BankChangeSignalId; state: SignalState; text: string }

export interface BankChangeContext {
  /** From/sender address on the bill's email, if the bill came by email. */
  senderEmail?: string | null
  replyToEmail?: string | null
  /** The supplier's known addresses (pos_suppliers.email / order_email). */
  knownSupplierEmails?: Array<string | null | undefined>
  /** This bill's total, DOLLARS. */
  amount?: number | null
  /** Totals of this supplier's previous bills, DOLLARS. `null` = history not available. */
  priorAmounts?: number[] | null
  receivedAt?: Date | null
  timezone?: string | null
  /** ISO dates. Defaults to the AU list in award-rates.ts; dates past its end are unknown. */
  publicHolidays?: string[]
}

function localParts(at: Date, tz: string): { date: string; dow: number; hour: number } {
  const fmt = (zone: string) => new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: 'numeric', hour12: false,
  }).formatToParts(at)
  let parts: Intl.DateTimeFormatPart[]
  try { parts = fmt(tz) } catch { parts = fmt('Australia/Melbourne') }
  const g = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday').slice(0, 3))
  return { date: `${g('year')}-${g('month')}-${g('day')}`, dow, hour: Number(g('hour')) % 24 }
}

function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export function assessBankChangeContext(ctx: BankChangeContext): BankChangeSignal[] {
  const out: BankChangeSignal[] = []

  // 1. Look-alike sender.
  const sender = domainOfEmail(ctx.senderEmail ?? null)
  const known = (ctx.knownSupplierEmails ?? []).map(e => domainOfEmail(e ?? null))
    .filter((d): d is string => !!d && !FREE_MAIL_DOMAINS.has(d))
  if (!sender || known.length === 0) {
    out.push({ id: 'lookalike_sender', state: 'unknown', text: "Sender's address vs the supplier's usual address: unknown (not on record)." })
  } else {
    const a = assessHost(sender, known.map(d => ({ name: 'the supplier', domain: d })))
    if (a.lookalikes.length > 0) out.push({ id: 'lookalike_sender', state: 'flag', text: `Sent from ${sender}, which imitates the supplier's usual address (${known[0]}).` })
    else if (a.official) out.push({ id: 'lookalike_sender', state: 'clear', text: `Sent from the supplier's usual domain (${registrableDomain(sender)}). A real mailbox can still be hacked.` })
    else out.push({ id: 'lookalike_sender', state: 'flag', text: `Sent from ${sender}, not the supplier's usual address (${known[0]}).` })
  }

  // 2. Reply-to mismatch.
  const reply = domainOfEmail(ctx.replyToEmail ?? null)
  if (!sender || !reply) out.push({ id: 'reply_to_mismatch', state: 'unknown', text: 'Reply-to address: unknown.' })
  else if (registrableDomain(normaliseHost(reply)) !== registrableDomain(normaliseHost(sender))) {
    out.push({ id: 'reply_to_mismatch', state: 'flag', text: `Replies would go to ${reply}, not ${sender} — a common way to hijack the conversation.` })
  } else out.push({ id: 'reply_to_mismatch', state: 'clear', text: 'Replies go back to the sending domain.' })

  // 3. Off-pattern amount.
  const amt = ctx.amount == null ? null : Number(ctx.amount)
  if (amt == null || !Number.isFinite(amt) || ctx.priorAmounts == null) {
    out.push({ id: 'off_pattern_amount', state: 'unknown', text: "Amount vs this supplier's usual bills: unknown." })
  } else {
    const prior = ctx.priorAmounts.map(Number).filter(n => Number.isFinite(n) && n > 0)
    if (prior.length === 0) {
      out.push(amt >= FIRST_BILL_LARGE_DOLLARS
        ? { id: 'off_pattern_amount', state: 'flag', text: `First bill on record from this supplier, and it is large ($${amt.toFixed(2)}).` }
        : { id: 'off_pattern_amount', state: 'clear', text: `First bill on record from this supplier ($${amt.toFixed(2)}).` })
    } else {
      const med = median(prior)
      out.push(amt >= OFF_PATTERN_MULTIPLE * med
        ? { id: 'off_pattern_amount', state: 'flag', text: `$${amt.toFixed(2)} is ${(amt / med).toFixed(1)}× this supplier's usual bill ($${med.toFixed(2)}).` }
        : { id: 'off_pattern_amount', state: 'clear', text: `In line with this supplier's usual bills (usually $${med.toFixed(2)}).` })
    }
  }

  // 4. Timing.
  if (!ctx.receivedAt || !Number.isFinite(ctx.receivedAt.getTime())) {
    out.push({ id: 'risky_timing', state: 'unknown', text: 'When it arrived: unknown.' })
  } else {
    const { date, dow, hour } = localParts(ctx.receivedAt, ctx.timezone || 'Australia/Melbourne')
    const hols = ctx.publicHolidays ?? PUBLIC_HOLIDAYS
    const lastKnown = [...hols].sort().pop() ?? ''
    const reasons: string[] = []
    if (dow === 5 && hour >= 12) reasons.push('Friday afternoon')
    if (dow === 6 || dow === 0) reasons.push('a weekend')
    const holidayKnown = addDays(date, 1) <= lastKnown
    if (hols.includes(date)) reasons.push('a public holiday')
    else if (hols.includes(addDays(date, 1))) reasons.push('the day before a public holiday')
    if (reasons.length) out.push({ id: 'risky_timing', state: 'flag', text: `Arrived on ${reasons.join(' / ')} — when it is hardest to reach the supplier or the bank.` })
    else if (!holidayKnown) out.push({ id: 'risky_timing', state: 'unknown', text: 'Not a Friday afternoon or weekend; public-holiday check unknown (holiday list does not cover this date).' })
    else out.push({ id: 'risky_timing', state: 'clear', text: 'Arrived on an ordinary business day.' })
  }
  return out
}

export interface PaymentChangeCard {
  title: string
  subtitle: string
  priority: 'urgent'
  aria_reason: string
  payload: {
    type: typeof PAYMENT_CHANGE_KIND
    bill_key: string
    supplier_id: string | null
    supplier_name: string
    invoice_number: string | null
    changed: PaymentField[]
    rows: Array<Record<string, string>>
    diff: { before: string; after: string }
    /** SCAM-QW5 — present only when the caller supplied context. */
    extra_signals?: BankChangeSignal[]
  }
}

/** The owner card for a detected change, or null when nothing changed. Masked values only. */
export function buildPaymentChangeCard(
  bill: { billKey: string; supplierId: string | null; supplierName: string; invoiceNumber: string | null },
  change: PaymentChange,
  extra?: BankChangeSignal[],
): PaymentChangeCard | null {
  if (change.status !== 'changed') return null
  const what = change.changed.map(f => LABEL[f]).join(' and ')
  const card = buildBaseCard(bill, change, what)
  if (extra && extra.length) {
    const flagged = extra.filter(e => e.state === 'flag')
    if (flagged.length) card.aria_reason += ' Also: ' + flagged.map(f => f.text).join(' ')
    card.payload.extra_signals = extra
    for (const e of extra) card.payload.rows.push({ field: SIGNAL_LABEL[e.id], change: (e.state === 'flag' ? '⚠ ' : e.state === 'unknown' ? '? ' : '') + e.text })
  }
  return card
}

const SIGNAL_LABEL: Record<BankChangeSignalId, string> = {
  lookalike_sender: 'Sender', reply_to_mismatch: 'Reply-to', off_pattern_amount: 'Amount', risky_timing: 'Timing',
}

function buildBaseCard(
  bill: { billKey: string; supplierId: string | null; supplierName: string; invoiceNumber: string | null },
  change: PaymentChange,
  what: string,
): PaymentChangeCard {
  return {
    title: `${bill.supplierName}'s bank details changed on ${bill.invoiceNumber ? 'bill ' + bill.invoiceNumber : 'their latest bill'}`,
    subtitle: 'Call the supplier on a number you already have before paying this bill. Aria has not changed or held any payment.',
    priority: 'urgent',
    aria_reason: `The ${what} on this bill differ${change.changed.length > 1 ? '' : 's'} from the details last seen for ${bill.supplierName}. ` +
      'Changed bank details on an invoice are the usual shape of invoice-redirection fraud. Confirm by phone, not by replying to the email the bill came in.',
    payload: {
      type: PAYMENT_CHANGE_KIND,
      bill_key: bill.billKey,
      supplier_id: bill.supplierId,
      supplier_name: bill.supplierName,
      invoice_number: bill.invoiceNumber,
      changed: change.changed,
      rows: change.diff.map(d => ({ field: LABEL[d.field], change: `${d.before} → ${d.after}` })),
      diff: { before: change.diff.map(d => `${LABEL[d.field]} ${d.before}`).join(', '), after: change.diff.map(d => `${LABEL[d.field]} ${d.after}`).join(', ') },
    },
  }
}
