import { createHash, createHmac } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getFingerprintSecret } from '@/lib/security/pay-safe'
import { reviewSupplierBill, reviewSupplierPaymentDetails } from './invoice-dock-review'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { mask, normPaymentField, PAYMENT_CHANGE_KIND, type PaymentChange, type PaymentDetails, type PaymentField } from './supplier-payment-details'

/**
 * GAPS-1 (B13 / #20, #21) — THE CALLER THE BILL CHECKS NEVER HAD. When a supplier bill is scanned:
 *   1. its lines are matched to what was ordered and received (reviewSupplierBill);
 *   2. its bank details are compared with the ones on that supplier's last bill.
 * Either raises one card in "Waiting on you". Nothing is held, paid, edited or sent. A check that could not
 * run says so: "couldn't check" is never shown as "fine".
 */
export interface ScannedBill {
  supplierName: string | null
  invoiceNumber: string | null
  invoiceDate: string | null
  total: number | null
  lines: Array<{ description: string; quantity: number | null; unitPrice: number | null; productId?: string | null }>
  /** Only prices known to be before GST are compared; otherwise a price is unknown, not 10% "too high". */
  pricesExGst: boolean
  payment: PaymentDetails | null
  /** MS-MONEY (V6) — who emailed it, when it came by email. Feeds the look-alike and reply-to checks. */
  sender?: { email: string; replyTo: string | null } | null
}
export interface BillCheck {
  dock: 'raised' | 'matched' | 'no_delivery' | 'unknown_supplier' | 'failed'
  bank: 'changed' | 'unchanged' | 'first_seen' | 'not_on_bill' | 'cannot_compare' | 'failed'
  message: string
  /** Show the scam check beside it. */
  warn: boolean
}

const FIELDS: PaymentField[] = ['bsb', 'accountNumber', 'accountName', 'payId']
type Seen = Partial<Record<PaymentField, { fp: string; mask: string }>>

export function fingerprintFields(d: PaymentDetails | null, secret: string): Seen {
  const out: Seen = {}
  for (const f of FIELDS) {
    const n = normPaymentField(f, d?.[f])
    if (n) out[f] = { fp: createHmac('sha256', secret).update('supplier-seen-1:' + f + ':' + n).digest('hex'), mask: mask(f, d?.[f]) }
  }
  return out
}
/** Same rule as detectPaymentDetailChange, on fingerprints: a field missing on either side proves nothing. Pure. */
export function compareSeen(now: Seen, before: Seen | null): PaymentChange {
  if (FIELDS.every(f => !now[f])) return { status: 'not_on_bill', changed: [], diff: [] }
  if (!before || FIELDS.every(f => !before[f])) return { status: 'no_baseline', changed: [], diff: [] }
  const changed = FIELDS.filter(f => now[f] && before[f] && now[f]!.fp !== before[f]!.fp)
  return { status: changed.length ? 'changed' : 'unchanged', changed, diff: changed.map(f => ({ field: f, before: before[f]!.mask, after: now[f]!.mask })) }
}

const tidy = (s: string) => s.toLowerCase().replace(/\b(pty|ltd|limited|p\/l|the|co|company|australia|aust)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
/** One supplier or none: two that both fit is not a match. Pure. */
export function matchSupplier(name: string | null, suppliers: Array<{ id: string; name: string | null }>): string | null {
  const want = tidy(name ?? '')
  if (want.length < 3) return null
  const all = suppliers.map(s => ({ id: s.id, n: tidy(s.name ?? '') })).filter(s => s.n.length >= 3)
  const exact = all.filter(s => s.n === want)
  if (exact.length > 0) return exact.length === 1 ? exact[0].id : null
  const near = all.filter(s => (' ' + want + ' ').includes(' ' + s.n + ' ') || (' ' + s.n + ' ').includes(' ' + want + ' '))
  return near.length === 1 ? near[0].id : null
}

/**
 * FEAT-186 — where the last details seen are kept: one agent_settings document per business
 * ('supplier_bank_seen', { suppliers: { <supplier id>: fields } }) through the shared compare-and-swap writer, so
 * this protection works without a new table (ddl-pack 16 is not needed). Only keyed fingerprints and the last three
 * digits are in it. The owner's own session can reach that row; the fingerprint key is on the server only.
 */
interface SeenDoc { suppliers: Record<string, { fields: Seen; bill_key: string; seen_at: string }> }
function normaliseSeen(raw: unknown): SeenDoc {
  const s = raw && typeof raw === 'object' ? (raw as { suppliers?: unknown }).suppliers : null
  return { suppliers: s && typeof s === 'object' && !Array.isArray(s) ? { ...(s as SeenDoc['suppliers']) } : {} }
}
const rememberSeen = (bid: string, supplierId: string, now: Seen, billKey: string) => mutateDoc(bid, 'supplier_bank_seen', normaliseSeen, d => ({
  doc: { suppliers: { ...d.suppliers, [supplierId]: { fields: { ...(d.suppliers[supplierId]?.fields ?? {}), ...now }, bill_key: billKey, seen_at: new Date().toISOString() } } },
}))

async function checkBank(sb: SupabaseClient, bid: string, bill: ScannedBill, supplierId: string, billKey: string): Promise<BillCheck['bank']> {
  if (FIELDS.every(f => !normPaymentField(f, bill.payment?.[f]))) return 'not_on_bill'
  const secret = getFingerprintSecret()
  if (!secret) return 'cannot_compare'
  const now = fingerprintFields(bill.payment, secret)
  let before: Seen | null
  try { before = normaliseSeen((await loadDoc(bid, 'supplier_bank_seen')).config).suppliers[supplierId]?.fields ?? null } catch (e) {
    console.error('[bill-checks] last-seen read failed:', (e as Error).message)
    return 'failed'
  }
  const change = compareSeen(now, before)
  if (change.status === 'changed') {
    // The old details stay the ones on file until the owner says yes to THIS card, which asks them to phone
    // first: storing the new ones now would make the scammer's second bill look normal.
    const key = createHash('sha256').update(FIELDS.map(f => now[f]?.fp ?? '').join('|')).digest('hex').slice(0, 32)
    const { data: ok, error: okErr } = await sb.from('aria_autopilot_actions').select('id').eq('business_id', bid).eq('kind', PAYMENT_CHANGE_KIND)
      .in('status', ['approved', 'executed']).eq('action_data->>supplier_id', supplierId).eq('action_data->>details_key', key).limit(1)
    if (okErr) console.error('[bill-checks] confirmation read failed; still flagged:', okErr.message)
    if (ok && ok.length > 0) {
      await rememberSeen(bid, supplierId, now, billKey).catch((e: Error) => console.error('[bill-checks] confirmed details not saved:', e.message))
      return 'unchanged'
    }
    await reviewSupplierPaymentDetails(sb, bid, { billKey, supplierId, supplierName: bill.supplierName ?? 'This supplier', invoiceNumber: bill.invoiceNumber }, bill.payment, null, { amount: bill.total, receivedAt: new Date(), ...(bill.sender ? { senderEmail: bill.sender.email, replyToEmail: bill.sender.replyTo } : {}) }, { ...change, key })
    return 'changed'
  }
  try { await rememberSeen(bid, supplierId, now, billKey) } catch (e) { console.error('[bill-checks] last-seen not saved:', (e as Error).message); return change.status === 'no_baseline' ? 'cannot_compare' : 'unchanged' }
  return change.status === 'no_baseline' ? 'first_seen' : 'unchanged'
}

export function billCheckMessage(dock: BillCheck['dock'], bank: BillCheck['bank'], supplier: string): string {
  const d = { raised: 'This bill doesn’t match what arrived. The details are in Waiting on you.', matched: 'This bill matches your last received order.', no_delivery: 'There is no received order from ' + supplier + ' to check this bill against.', unknown_supplier: '“' + supplier + '” isn’t in your supplier list, so I couldn’t check this bill against a delivery or their usual bank details.', failed: 'I couldn’t check this bill against the delivery just now.' }[dock]
  const b = { changed: 'The bank details are different from their last bill. Don’t pay it until you’ve phoned them on a number you already have.', unchanged: 'The bank details are the same as last time.', first_seen: 'It’s the first bill I’ve seen with their bank details. Phone them on a number you already have before the first payment.', not_on_bill: '', cannot_compare: 'I can’t compare the bank details with earlier bills yet, so check them yourself before you pay.', failed: 'I couldn’t check the bank details just now, so check them yourself before you pay.' }[bank]
  return (bank === 'changed' ? [b, d] : [d, b]).filter(Boolean).join(' ')
}

export async function checkScannedBill(bid: string, bill: ScannedBill, sb: SupabaseClient = supabaseAdmin): Promise<BillCheck> {
  const name = bill.supplierName?.trim() || 'This supplier'
  const done = (dock: BillCheck['dock'], bank: BillCheck['bank']): BillCheck => ({ dock, bank, message: billCheckMessage(dock, bank, name), warn: bank === 'changed' || bank === 'first_seen' || bank === 'cannot_compare' || bank === 'failed' })
  const onBill = FIELDS.some(f => normPaymentField(f, bill.payment?.[f]))
  const { data: suppliers, error } = await sb.from('pos_suppliers').select('id, name').eq('business_id', bid).limit(1000)
  if (error) { console.error('[bill-checks] suppliers read failed:', error.message); return done('failed', onBill ? 'failed' : 'not_on_bill') }
  const supplierId = matchSupplier(bill.supplierName, (suppliers ?? []) as Array<{ id: string; name: string | null }>)
  if (!supplierId) return done('unknown_supplier', onBill ? 'cannot_compare' : 'not_on_bill')
  const billKey = (supplierId + ':' + (bill.invoiceNumber ?? (bill.invoiceDate ?? 'undated') + ':' + (bill.total ?? 'no-total'))).slice(0, 200)
  // Bank first and apart: a failed delivery check must never hide a changed account.
  const bank = await checkBank(sb, bid, bill, supplierId, billKey).catch(e => { console.error('[bill-checks] bank check failed:', (e as Error).message); return 'failed' as const })
  let dock: BillCheck['dock']
  try {
    const r = await reviewSupplierBill(sb, bid, {
      billKey, supplierId, supplierName: name, invoiceNumber: bill.invoiceNumber, invoiceDate: bill.invoiceDate,
      lines: bill.lines.map((l, i) => ({ key: String(i), productId: l.productId ?? null, description: l.description, qtyBilled: l.quantity, unitPrice: bill.pricesExGst ? l.unitPrice : null })),
    }, { requireDelivery: true })
    dock = r.skipped === 'no_delivery' ? 'no_delivery' : r.proposed || r.skipped === 'already_pending' ? 'raised' : 'matched'
  } catch (e) { console.error('[bill-checks] delivery check failed:', (e as Error).message); dock = 'failed' }
  return done(dock, bank)
}

/** The model's `payment_details` → the fields we compare; anything else is dropped. Pure. */
export function readPayment(raw: unknown): PaymentDetails | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const s = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 120) : null)
  return { bsb: s(r.bsb), accountNumber: s(r.account_number), accountName: s(r.account_name), payId: s(r.payid) }
}
