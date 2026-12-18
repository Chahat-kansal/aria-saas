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
  }
}

/** The owner card for a detected change, or null when nothing changed. Masked values only. */
export function buildPaymentChangeCard(
  bill: { billKey: string; supplierId: string | null; supplierName: string; invoiceNumber: string | null },
  change: PaymentChange,
): PaymentChangeCard | null {
  if (change.status !== 'changed') return null
  const what = change.changed.map(f => LABEL[f]).join(' and ')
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
