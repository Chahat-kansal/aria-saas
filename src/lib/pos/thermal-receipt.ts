/** M66 — the thermal receipt of a sale, from the one invoice builder. Both till pages, sales history and "print again" use this. */
import { buildInvoice, cartLines, mark, TAXABLE_NOTE, type Seller } from '@/lib/pos/invoice'
import { receiptLogo, shopName } from '@/lib/brand/brand'
import { printReceipt, type ReceiptData } from '@/lib/pos/escpos'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sale = any
export function thermalReceipt(sale: Sale, seller: Seller | null | undefined, businessName: string | null | undefined): ReceiptData {
  const inv = buildInvoice({ seller: seller ?? { name: businessName ?? '', abn: null, gst_registered: null }, sale, lines: cartLines(sale.cartSnapshot, sale.tax_free_lines), buyer: sale.customerSnapshot?.name })
  const number = sale.sale_number && sale.sale_number !== '…' ? String(sale.sale_number) : null
  return {
    businessName: shopName(inv.seller.name, businessName), logoUrl: receiptLogo(inv.seller.logo) ?? undefined,
    businessAddress: inv.seller.address ?? undefined, businessPhone: inv.seller.phone ?? undefined, businessAbn: inv.abn ?? undefined,
    title: inv.title, buyer: inv.buyer ?? undefined, taxNote: inv.mixed ? TAXABLE_NOTE : undefined, hideTax: !inv.gstLabel, poweredBy: inv.seller.powered_by,
    receiptNumber: number ?? `not numbered yet (${String(sale.id ?? '').slice(-6) || '000'})`,
    date: sale.created_at ? new Date(sale.created_at).toLocaleString('en-AU') : new Date().toLocaleString('en-AU'),
    cashier: sale.served_by ?? undefined,
    items: inv.lines.map(l => ({ name: l.name + mark(inv, l), qty: l.qty, price: l.total })),
    discount: inv.discount || undefined, subtotal: inv.total - inv.gst, tip: inv.tip, tax: inv.gst, total: inv.total,
    paymentMethod: String(sale.payment_method ?? 'card').replace(/_/g, ' '),
    amountTendered: sale.cash_tendered ?? undefined, change: sale.change_given ?? undefined, loyaltyPoints: sale.loyaltyEarned ?? undefined,
  }
}
export const printSale = (sale: Sale, seller: Seller | null | undefined, businessName: string | null | undefined) => printReceipt(thermalReceipt(sale, seller, businessName))
