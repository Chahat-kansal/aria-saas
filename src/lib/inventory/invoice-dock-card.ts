// MB2 INVOICE-VS-DOCK — P3 OWNER CARD + DISPUTE DRAFT. Pure builder.
//
// One card per supplier bill: what was short, what crept, the dollar impact with a receipt for
// every figure, and a DRAFT dispute note the owner copies. Aria never sends it — contacting the
// supplier is parked (customer/supplier contact). Approving the card only records the owner's
// decision (/api/owner/decisions has no execute hook for this kind): no stock, cost or payment moves.
//
// GROUNDING-TEETH: a short line with no billed price contributes an UNKNOWN amount; the card's
// amount is then null and says so — never a partial sum shown as the total.

import { totalShortDollars, type BillLine, type LineMatch } from './invoice-dock-match'
import { HISTORY_DAYS, type CreepResult } from './invoice-price-creep'
import { formatWindow, type FigureReceipt } from '@/lib/aria/figure-receipt'

export const INVOICE_DOCK_KIND = 'invoice_dock_check'

export interface SupplierBill {
  /** Stable key for dedupe — e.g. supplier_invoices.id, or `${supplier}:${invoice_number}`. */
  billKey: string
  supplierId: string | null
  supplierName: string
  invoiceNumber: string | null
  invoiceDate: string | null
  /** The PO this bill is for, when known. */
  poId?: string | null
  lines: BillLine[]
  /** Contract unit price per product id, when the owner has one on file. */
  contractPrices?: Record<string, number>
}

export interface DockContext {
  poId: string | null
  poNumber: string | null
  receivedAt: string | null
  /** How the PO was chosen: given on the bill, or the supplier's latest received PO. */
  poBasis: 'bill' | 'latest_received' | 'none'
}

export interface InvoiceDockCard {
  title: string
  subtitle: string
  amount_cents: number | null
  priority: 'urgent' | 'important' | 'routine'
  aria_reason: string
  payload: {
    type: typeof INVOICE_DOCK_KIND
    bill_key: string
    supplier_id: string | null
    supplier_name: string
    invoice_number: string | null
    po_id: string | null
    po_basis: DockContext['poBasis']
    short_dollars: number | null
    rows: Array<Record<string, string>>
    lines: LineMatch[]
    creep: Record<string, CreepResult>
    draft_text: string
    draft_label: string
    /** TRUST-1 — one receipt per figure shown: `short_total`, `short:<key>`, `creep:<key>`. */
    figure_receipts: Record<string, FigureReceipt>
  }
}

const money = (n: number) => '$' + (Number(n) || 0).toFixed(2)

/** Build the card, or null when every line matched (nothing for the owner to decide). */
export function buildInvoiceDockCard(
  bill: SupplierBill,
  lines: LineMatch[],
  creep: Record<string, CreepResult>,
  dock: DockContext,
  computedAt: string = new Date().toISOString(),
): InvoiceDockCard | null {
  const short = lines.filter(l => l.flags.includes('short'))
  const crept = lines.filter(l => l.flags.includes('price_crept') || creep[l.key]?.flagged)
  const unmatched = lines.filter(l => l.status === 'unmatched')
  const unknown = lines.filter(l => l.status === 'unknown')
  if (short.length + crept.length + unmatched.length === 0) return null

  const shortTotal = short.length ? totalShortDollars(lines) : null
  const inv = bill.invoiceNumber ? `bill ${bill.invoiceNumber}` : 'bill'
  const poRef = dock.poNumber ?? (dock.poId ? 'the purchase order' : null)

  const headline: string[] = []
  if (short.length) headline.push(shortTotal != null ? `${money(shortTotal)} short` : `${short.length} line${short.length > 1 ? 's' : ''} short (amount unknown)`)
  if (crept.length) headline.push(`${crept.length} price rise${crept.length > 1 ? 's' : ''}`)
  if (unmatched.length) headline.push(`${unmatched.length} billed but not ordered`)
  const title = `${bill.supplierName} ${inv}: ${headline.join(', ')}`

  // Receipts — every figure names where it came from.
  const receipts: string[] = []
  for (const l of short) {
    const $ = l.shortDollars != null ? `${money(l.shortDollars)} = ${l.shortUnits} × ${money(l.billedUnitPrice!)} billed` : `${l.shortUnits} units, price not on the bill — amount unknown`
    const cnt = l.count === 'agrees' ? 'the next count agrees with the receipt'
      : l.count === 'disagrees' ? `the next count is off by ${l.countVarianceUnits} — check the receipt too`
      : 'no count since delivery'
    receipts.push(`${l.description}: billed ${l.qtyBilled} (${inv}), received ${l.qtyReceived}${poRef ? ` (${poRef}${dock.receivedAt ? ', received ' + dock.receivedAt.slice(0, 10) : ''})` : ''}; ${$}; ${cnt}.`)
  }
  for (const l of crept) {
    const c = creep[l.key]
    const bits: string[] = []
    if (l.priceDeltaPct != null && l.poUnitCost != null) bits.push(`${l.priceDeltaPct}% vs PO ${money(l.poUnitCost)}`)
    if (c?.vsContractPct != null) bits.push(`${c.vsContractPct}% vs contract`)
    if (c?.vsMedianPct != null && c.median != null) bits.push(`${c.vsMedianPct}% vs 90-day median ${money(c.median)} (received POs)`)
    receipts.push(`${l.description}: billed ${l.billedUnitPrice != null ? money(l.billedUnitPrice) : 'unknown'} a unit — ${bits.join('; ') || 'above reference'}.`)
  }
  for (const l of unmatched) receipts.push(`${l.description}: on the ${inv} but on no purchase-order line.`)
  if (unknown.length) receipts.push(`${unknown.length} line${unknown.length > 1 ? 's' : ''} could not be checked (quantity not recorded).`)
  if (dock.poBasis === 'latest_received') receipts.push('The bill named no PO; matched against this supplier\'s latest received order.')

  const rows: Array<Record<string, string>> = lines
    .filter(l => l.status !== 'matched')
    .map(l => ({
      item: l.description,
      status: l.status.replace('_', ' '),
      detail: l.flags.includes('short')
        ? `billed ${l.qtyBilled}, received ${l.qtyReceived}${l.shortDollars != null ? ' · ' + money(l.shortDollars) : ' · $ unknown'}`
        : l.status === 'price_crept' || creep[l.key]?.flagged
          ? (l.priceDeltaPct != null ? `+${l.priceDeltaPct}% vs PO` : creep[l.key]?.reason ?? '')
          : l.reason,
    }))

  // The draft the owner copies. Facts only; no tone, no threat, no claim beyond the receipts.
  const draftLines: string[] = []
  draftLines.push(`Hi ${bill.supplierName},`)
  draftLines.push('')
  draftLines.push(`Checking ${bill.invoiceNumber ? 'invoice ' + bill.invoiceNumber : 'your latest invoice'}${bill.invoiceDate ? ' dated ' + bill.invoiceDate : ''} against our delivery${poRef ? ' for ' + poRef : ''}:`)
  for (const l of short) draftLines.push(`- ${l.description}: invoiced ${l.qtyBilled}, we received ${l.qtyReceived}${l.shortDollars != null ? ` (${money(l.shortDollars)})` : ''}.`)
  for (const l of crept) draftLines.push(`- ${l.description}: invoiced at ${l.billedUnitPrice != null ? money(l.billedUnitPrice) : 'a price'} a unit${l.poUnitCost != null ? `; our order was at ${money(l.poUnitCost)}` : ''}.`)
  for (const l of unmatched) draftLines.push(`- ${l.description}: invoiced, but not on our order.`)
  draftLines.push('')
  draftLines.push(short.length ? 'Could you please send a credit note for the difference, or let us know if we have missed something?' : 'Could you please confirm the pricing, or let us know if it has changed?')
  draftLines.push('')
  draftLines.push('Thanks')

  // TRUST-1 receipts — built here, by the code that ran the comparison, never inferred later.
  const billSrc = `supplier bill ${bill.invoiceNumber ?? bill.billKey}`
  const recvSrc = `pos_purchase_order_items.quantity_received${dock.poNumber ? ' · ' + dock.poNumber : ''}`
  const figure_receipts: Record<string, FigureReceipt> = {}
  if (shortTotal != null) figure_receipts.short_total = { source: `${billSrc} qty × unit price − ${recvSrc}`, computedAt, kind: 'money' }
  for (const l of short) {
    if (l.shortDollars != null) figure_receipts['short:' + l.key] = { source: `${billSrc} (${l.description}) − ${recvSrc}`, computedAt, kind: 'money' }
  }
  const medianWindow = formatWindow(new Date(new Date(computedAt).getTime() - HISTORY_DAYS * 86400_000).toISOString(), computedAt, { toNow: true }) ?? undefined
  for (const l of crept) {
    const c = creep[l.key]
    const usesHistory = c?.vsMedianPct != null
    const refs: string[] = []
    if (l.priceDeltaPct != null) refs.push('pos_purchase_order_items.unit_cost (this PO)')
    if (c?.vsContractPct != null) refs.push('contract price')
    if (usesHistory) refs.push('median unit_cost of received POs')
    figure_receipts['creep:' + l.key] = {
      source: `${billSrc} unit price vs ${refs.join(' and ')}`,
      ...(usesHistory && medianWindow ? { window: medianWindow } : {}),
      computedAt,
      kind: 'percent',
    }
  }

  const priority: InvoiceDockCard['priority'] = (shortTotal != null && shortTotal >= 50) || crept.length >= 3 ? 'important' : 'routine'

  return {
    title,
    subtitle: 'Checked against the order, the delivery scan and the next count. Nothing has been sent or changed.',
    amount_cents: shortTotal != null ? Math.round(shortTotal * 100) : null,
    priority,
    aria_reason: receipts.join(' ') + (short.length && shortTotal == null ? ' Total short amount unknown: at least one short line has no price on the bill.' : ''),
    payload: {
      type: INVOICE_DOCK_KIND,
      bill_key: bill.billKey,
      supplier_id: bill.supplierId,
      supplier_name: bill.supplierName,
      invoice_number: bill.invoiceNumber,
      po_id: dock.poId,
      po_basis: dock.poBasis,
      short_dollars: shortTotal,
      rows,
      lines,
      creep,
      draft_text: draftLines.join('\n'),
      draft_label: 'Draft note to the supplier — copy it if you want to send it. Aria has not sent anything.',
      figure_receipts,
    },
  }
}
