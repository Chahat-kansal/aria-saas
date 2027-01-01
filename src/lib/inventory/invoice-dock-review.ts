import { allRows } from '@/lib/pos/read-all'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createDecision } from '@/lib/decisions/createDecision'
import { matchInvoiceToDock, type CountEvidence, type DockLine } from './invoice-dock-match'
import { assessPriceCreep, type CreepResult } from './invoice-price-creep'
import { loadPriceHistory } from './invoice-dock-load'
import { buildInvoiceDockCard, INVOICE_DOCK_KIND, type DockContext, type SupplierBill } from './invoice-dock-card'
import { assessBankChangeContext, buildPaymentChangeCard, detectPaymentDetailChange, PAYMENT_CHANGE_KIND, type BankChangeContext, type BankChangeSignal, type PaymentChange, type PaymentDetails } from './supplier-payment-details'

// MB2 INVOICE-VS-DOCK — the runner. Reads the dock for one supplier bill, runs the three-way match
// (P1) and price creep (P2), and PROPOSES one owner card (P3) through the canonical decision path.
//
// PROPOSE ONLY: reads pos_purchase_orders / pos_purchase_order_items / pos_stocktakes /
// pos_stocktake_items; the ONLY write is one pending aria_autopilot_actions row via createDecision.
// Never adjusts stock, cost, a bill's status, or any payment. Never contacts the supplier.
//
// CALLED BY (GAPS-1, 23 Dec 2026): bill-checks.ts, from the bill scan and a bill photo in Ask.
// RULE 11: no LLM call anywhere on this path.

export interface ReviewResult {
  proposed: boolean
  decisionId: string | null
  skipped?: 'already_pending' | 'nothing_to_raise' | 'no_delivery'
}

async function loadDock(sb: SupabaseClient, businessId: string, bill: SupplierBill): Promise<{ dock: DockLine[]; ctx: DockContext }> {
  type PoRow = { id: string; order_number: string | null; received_at: string | null }
  let po: PoRow | null = null
  let basis: DockContext['poBasis'] = 'none'
  if (bill.poId) {
    const { data, error } = await sb.from('pos_purchase_orders').select('id, order_number, received_at')
      .eq('business_id', businessId).eq('id', bill.poId).maybeSingle()
    if (error) throw new Error('[invoice-dock] PO read failed: ' + error.message)
    if (data) { po = data as PoRow; basis = 'bill' }
  } else if (bill.supplierId) {
    let q = sb.from('pos_purchase_orders').select('id, order_number, received_at')
      .eq('business_id', businessId).eq('supplier_id', bill.supplierId).eq('status', 'received')
    if (bill.invoiceDate) q = q.lte('received_at', bill.invoiceDate + 'T23:59:59Z')
    const { data, error } = await q.order('received_at', { ascending: false }).limit(1)
    if (error) throw new Error('[invoice-dock] latest PO read failed: ' + error.message)
    if (data && data[0]) { po = data[0] as PoRow; basis = 'latest_received' }
  }
  const ctx: DockContext = { poId: po?.id ?? null, poNumber: po?.order_number ?? null, receivedAt: po?.received_at ?? null, poBasis: basis }
  if (!po) return { dock: [], ctx }

  const { data: items, error: iErr } = await sb.from('pos_purchase_order_items')
    .select('id, product_id, product_name, quantity_ordered, quantity_received, unit_cost')
    .eq('order_id', po.id).limit(1000)
  if (iErr) throw new Error('[invoice-dock] PO lines read failed: ' + iErr.message)
  const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)
  const dock: DockLine[] = (items ?? []).map(i => ({
    poLineId: i.id as string,
    productId: (i.product_id as string | null) ?? null,
    productName: String(i.product_name ?? ''),
    qtyOrdered: num(i.quantity_ordered),
    qtyReceived: num(i.quantity_received),
    unitCost: num(i.unit_cost),
  }))
  return { dock, ctx }
}

async function loadCountsAfter(sb: SupabaseClient, businessId: string, productIds: string[], afterIso: string | null): Promise<CountEvidence[]> {
  if (!afterIso || productIds.length === 0) return []
  const { data: takes, error } = await sb.from('pos_stocktakes').select('id, completed_at')
    .eq('business_id', businessId).not('completed_at', 'is', null).gte('completed_at', afterIso)
    .order('completed_at', { ascending: true }).limit(20)
  if (error) throw new Error('[invoice-dock] stocktake read failed: ' + error.message)
  if (!takes || takes.length === 0) return []
  const when = new Map(takes.map(t => [t.id as string, t.completed_at as string]))
  const { data: rows, error: rErr } = await allRows(sb.from('pos_stocktake_items')
    .select('stocktake_id, product_id, expected_qty, counted_qty')
    .in('stocktake_id', Array.from(when.keys())).in('product_id', productIds).order('id'))
  if (rErr) throw new Error('[invoice-dock] stocktake items read failed: ' + rErr.message)
  return (rows ?? []).filter(r => r.product_id).map(r => ({
    productId: r.product_id as string,
    countedAt: when.get(r.stocktake_id as string) ?? '',
    varianceUnits: r.counted_qty == null || r.expected_qty == null ? null : Number(r.counted_qty) - Number(r.expected_qty),
  }))
}

/** Check one supplier bill against the dock and propose an owner card if anything is off. */
export async function reviewSupplierBill(sb: SupabaseClient, businessId: string, bill: SupplierBill, opts: { /** GAPS-1 — with no received order, say so instead of calling every line "billed but not ordered". */ requireDelivery?: boolean } = {}): Promise<ReviewResult> {
  // Dedupe: one pending card per bill.
  const { data: existing, error: exErr } = await sb.from('aria_autopilot_actions').select('id')
    .eq('business_id', businessId).eq('kind', INVOICE_DOCK_KIND).eq('status', 'pending')
    .eq('action_data->>bill_key', bill.billKey).limit(1)
  if (exErr) throw new Error('[invoice-dock] dedupe read failed: ' + exErr.message)
  if (existing && existing.length > 0) return { proposed: false, decisionId: null, skipped: 'already_pending' }

  const { dock, ctx } = await loadDock(sb, businessId, bill)
  if (opts.requireDelivery && dock.length === 0) return { proposed: false, decisionId: null, skipped: 'no_delivery' }
  const productIds = dock.map(d => d.productId).filter((p): p is string => !!p)
  const counts = await loadCountsAfter(sb, businessId, productIds, ctx.receivedAt)
  const lines = matchInvoiceToDock(bill.lines, dock, counts)

  const history = bill.supplierId ? await loadPriceHistory(sb, businessId, bill.supplierId, productIds) : new Map<string, number[]>()
  const creep: Record<string, CreepResult> = {}
  for (const l of lines) {
    const pid = dock.find(d => d.poLineId === l.poLineId)?.productId ?? null
    creep[l.key] = assessPriceCreep({
      unitPrice: l.billedUnitPrice,
      contractPrice: pid && bill.contractPrices ? bill.contractPrices[pid] ?? null : null,
      history: pid ? history.get(pid) ?? [] : [],
    })
  }

  const card = buildInvoiceDockCard(bill, lines, creep, ctx)
  if (!card) return { proposed: false, decisionId: null, skipped: 'nothing_to_raise' }

  const decisionId = await createDecision({
    business_id: businessId,
    domain: 'supply',
    kind: INVOICE_DOCK_KIND,
    title: card.title,
    subtitle: card.subtitle,
    amount_cents: card.amount_cents,
    payload: card.payload as unknown as Record<string, unknown>,
    aria_reason: card.aria_reason,
    priority: card.priority,
    category: 'supplier',
    agent_type: 'invoice_dock',
  })
  return { proposed: decisionId != null, decisionId }
}

/**
 * MB2 P4 — flag a change of supplier bank details as an URGENT owner card. FLAG ONLY: no payment,
 * export or bill is held or edited (holding is founder decision D4 — parked). `lastSeen` is supplied
 * by the caller because no table stores a supplier's payment details yet (parked: DDL).
 */
export async function reviewSupplierPaymentDetails(
  sb: SupabaseClient,
  businessId: string,
  bill: Pick<SupplierBill, 'billKey' | 'supplierId' | 'supplierName' | 'invoiceNumber'>,
  current: PaymentDetails | null,
  lastSeen: PaymentDetails | null,
  /** SCAM-QW5 — optional: how the bill arrived. Omitted → the card is exactly as before. */
  context?: BankChangeContext,
  /** GAPS-1 — already compared by fingerprint (bill-checks.ts): the raw earlier details are never stored. */
  compared?: PaymentChange & { /** names these exact new details, so a yes on this card accepts only them */ key?: string },
): Promise<ReviewResult & { status: PaymentChange['status'] }> {
  const change = compared ?? detectPaymentDetailChange(current, lastSeen)
  const extra = change.status === 'changed' && context ? await loadBankChangeSignals(sb, businessId, bill, context) : undefined
  const card = buildPaymentChangeCard(bill, change, extra)
  if (!card) return { proposed: false, decisionId: null, skipped: 'nothing_to_raise', status: change.status }

  const { data: existing, error: exErr } = await sb.from('aria_autopilot_actions').select('id')
    .eq('business_id', businessId).eq('kind', PAYMENT_CHANGE_KIND).eq('status', 'pending')
    .eq('action_data->>bill_key', bill.billKey).limit(1)
  if (exErr) throw new Error('[invoice-dock] dedupe read failed: ' + exErr.message)
  if (existing && existing.length > 0) return { proposed: false, decisionId: null, skipped: 'already_pending', status: change.status }

  const decisionId = await createDecision({
    business_id: businessId,
    domain: 'money',
    kind: PAYMENT_CHANGE_KIND,
    title: card.title,
    subtitle: card.subtitle,
    payload: { ...(card.payload as unknown as Record<string, unknown>), ...(compared?.key ? { details_key: compared.key } : {}) },
    aria_reason: card.aria_reason,
    priority: card.priority,
    category: 'supplier',
    agent_type: 'invoice_dock',
  })
  return { proposed: decisionId != null, decisionId, status: change.status }
}

/**
 * SCAM-QW5 — fill what the caller did not supply from data Aria already holds, then assess. Every
 * failed read leaves its signal UNKNOWN (never clear): supplier emails from pos_suppliers, prior
 * bill totals from supplier_invoices (matched by supplier_name — that table has no supplier_id),
 * timezone from businesses.
 */
async function loadBankChangeSignals(
  sb: SupabaseClient,
  businessId: string,
  bill: Pick<SupplierBill, 'supplierId' | 'supplierName' | 'invoiceNumber'>,
  context: BankChangeContext,
): Promise<BankChangeSignal[]> {
  const ctx: BankChangeContext = { ...context }
  if (ctx.knownSupplierEmails === undefined && bill.supplierId) {
    const { data, error } = await sb.from('pos_suppliers').select('email, order_email')
      .eq('business_id', businessId).eq('id', bill.supplierId).limit(1)
    if (error) console.error('[invoice-dock] supplier email read failed', error.message)
    else ctx.knownSupplierEmails = (data ?? []).flatMap(r => [r.email as string | null, r.order_email as string | null])
  }
  if (ctx.priorAmounts === undefined && bill.supplierName) {
    let q = sb.from('supplier_invoices').select('total, invoice_number')
      .eq('business_id', businessId).ilike('supplier_name', bill.supplierName.replace(/[%_\\]/g, m => '\\' + m))
    if (bill.invoiceNumber) q = q.neq('invoice_number', bill.invoiceNumber)
    const { data, error } = await allRows(q.order('id'))
    if (error) { console.error('[invoice-dock] prior bills read failed', error.message); ctx.priorAmounts = null }
    else ctx.priorAmounts = (data ?? []).map(r => Number(r.total)).filter(n => Number.isFinite(n))
  }
  if (ctx.timezone === undefined) {
    const { data, error } = await sb.from('businesses').select('timezone').eq('id', businessId).maybeSingle()
    if (error) console.error('[invoice-dock] timezone read failed', error.message)
    ctx.timezone = (data?.timezone as string | null) ?? null
  }
  return assessBankChangeContext(ctx)
}
