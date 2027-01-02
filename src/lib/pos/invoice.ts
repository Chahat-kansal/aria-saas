/**
 * POS-1 — one answer to "what must this receipt say?", for the screen, the browser print, the thermal
 * printer, the email and the customer's link. Each had its own: two never said "tax invoice", two left out
 * the ABN, one worked GST out as 1/11 of a bill with GST-free items on it. Pure.
 *
 * A tax invoice needs: the words, the seller's name and ABN, the date, what was sold, the GST, which items
 * are taxable when not all are, and from $1,000 the buyer's name or ABN (ATO, "What your invoice needs to
 * include", read for docs/aria/POS-GAP-2026-12-23.md).
 */
export interface Seller { name: string; abn: string | null; gst_registered: boolean | null; address?: string | null; phone?: string | null; /** MS-BRAND — as stored; lib/brand/brand.ts gives the printer's copy and the full address. */ logo?: string | null; /** M80-2 — false only when the shop's plan lets it hide "Powered by Aria" and the owner has. */ powered_by?: boolean }
export interface InvoiceLine { name: string; qty: number; unit: number; total: number; /** false = no GST in it */ taxable: boolean; notes?: string[] }
export interface Invoice {
  title: 'Tax invoice' | 'Receipt' | 'Refund'
  seller: Seller
  abn: string | null
  lines: InvoiceLine[]
  discount: number
  gst: number
  /** null = the business is not registered for GST: it must not show any. */
  gstLabel: string | null
  total: number
  /** POS-2 — given on top. Not part of the sale, no GST. */
  tip: number
  /** Some items carry GST and some do not: the taxable ones are marked. */
  mixed: boolean
  buyer: string | null
  needsBuyer: boolean
}
export const BUYER_FROM = 1000
export const TAXABLE_NOTE = '* Taxable item (GST included)'

export function formatAbn(abn: string | null | undefined): string | null {
  const d = String(abn ?? '').replace(/\D/g, '')
  return d.length === 11 ? `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : String(abn ?? '').trim() || null
}

export function buildInvoice(p: {
  seller: Seller
  sale: { total_amount?: number | string | null; tax_amount?: number | string | null; discount_amount?: number | string | null; tip_total?: number | string | null; status?: string | null; customer_name?: string | null }
  lines: InvoiceLine[]
  buyer?: string | null
}): Invoice {
  const total = Number(p.sale.total_amount) || 0
  const registered = p.seller.gst_registered !== false
  const anyTaxable = p.lines.some(l => l.taxable && l.total !== 0)
  // Before the server answers there is no saved figure: only a bill where everything is taxable can be split simply.
  const gst = !registered ? 0 : p.sale.tax_amount != null ? Number(p.sale.tax_amount) || 0 : p.lines.length === 0 || p.lines.every(l => l.taxable) ? Math.round((total - total / 1.1) * 100) / 100 : 0
  const abn = formatAbn(p.seller.abn), buyer = p.buyer?.trim() || p.sale.customer_name?.trim() || null
  return {
    title: total < 0 || p.sale.status === 'refunded' ? 'Refund' : registered && abn && gst > 0 ? 'Tax invoice' : 'Receipt',
    seller: p.seller, abn, lines: p.lines, discount: Math.max(0, Number(p.sale.discount_amount) || 0), gst,
    gstLabel: registered ? 'GST included' : null, total, tip: Math.max(0, Number(p.sale.tip_total) || 0),
    mixed: registered && anyTaxable && p.lines.some(l => !l.taxable && l.total !== 0),
    buyer, needsBuyer: registered && !!abn && gst > 0 && total >= BUYER_FROM && !buyer,
  }
}
export const mark = (inv: Pick<Invoice, 'mixed'>, l: Pick<InvoiceLine, 'taxable'>): string => (inv.mixed && l.taxable ? ' *' : '')

/** The till's own cart lines. The server names the lines with no GST in them (tax_free_lines) once it has saved the sale. */
export function cartLines(cart: Array<{ product?: { name?: string; tax_rate?: number | null; gst_exempt?: boolean | null }; label?: string; qty: number; unitPrice: number; discount_percent?: number; modifierDetails?: Array<{ name: string }>; tax_rate?: number | null }> | null | undefined, taxFree?: number[] | null): InvoiceLine[] {
  return (cart ?? []).map((i, n) => {
    const rate = i.tax_rate ?? i.product?.tax_rate
    return {
      name: i.label ?? i.product?.name ?? 'Item', qty: i.qty, unit: i.unitPrice, total: Math.round(i.unitPrice * i.qty * (1 - (i.discount_percent ?? 0) / 100) * 100) / 100,
      taxable: taxFree ? !taxFree.includes(n) : !(i.product?.gst_exempt || (rate != null && Number(rate) === 0)),
    }
  })
}
/** Saved lines. */
export const savedLines = (items: Array<{ product_name?: string | null; quantity?: number | null; unit_price?: number | null; line_total?: number | null; tax_rate?: number | null }> | null | undefined): InvoiceLine[] =>
  (items ?? []).map(i => ({ name: i.product_name ?? 'Item', qty: Number(i.quantity) || 0, unit: Number(i.unit_price) || 0, total: Number(i.line_total) || 0, taxable: !(i.tax_rate != null && Number(i.tax_rate) === 0) }))

/** Text a shop or customer typed, on its way into HTML. */
export const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
