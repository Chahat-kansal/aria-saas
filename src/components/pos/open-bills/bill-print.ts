/** POS-2 — the bill to put on the table. It is not a receipt: nothing has been paid, and it says so. */
import type { Bill } from './useOpenBills'
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const money = (n: number) => 'A$' + (Number(n) || 0).toFixed(2)
/** GST inside the price, line by line: GST-free items carry none. */
export const gstIn = (lines: Array<{ line_total: number; tax_rate: number | null }>): number => Math.round(lines.reduce((s, l) => { const r = l.tax_rate == null ? 10 : Number(l.tax_rate) || 0; return s + l.line_total - l.line_total / (1 + r / 100) }, 0) * 100) / 100

export function billHtml(bill: Bill, businessName: string, extra: Array<{ label: string; amount: number }> = []): string {
  const total = bill.total + extra.reduce((s, x) => s + x.amount, 0)
  const row = (a: string, b: string, bold = false) => `<div style="display:flex;justify-content:space-between;gap:8px${bold ? ';font-weight:700' : ''}"><span>${esc(a)}</span><span style="white-space:nowrap">${esc(b)}</span></div>`
  const line = '<div style="border-top:1px dashed #000;margin:6px 0"></div>'
  return `<!doctype html><meta charset="utf-8"><title>Bill</title><body style="font:13px/1.45 monospace;width:72mm;margin:0 auto;padding:4mm;color:#000;background:#fff">`
    + `<div style="text-align:center"><strong style="font-size:15px">${esc(businessName)}</strong><br>${esc(bill.label)}${bill.number ? '<br>' + esc(bill.number) : ''}<br>${new Date().toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>${line}`
    + bill.lines.map(l => row(`${l.quantity} × ${l.product_name}`, money(l.line_total))).join('') + line
    + extra.map(x => row(x.label, money(x.amount))).join('') + row('Total', money(total), true)
    + (bill.paid > 0 ? row('Already paid', '−' + money(bill.paid)) + row('To pay', money(total - bill.paid), true) : '')
    + `${line}<div style="text-align:center">Not paid yet. This is not a tax invoice.</div></body>`
}
export function printBill(html: string): boolean {
  const w = window.open('', '_blank', 'width=400,height=640')
  if (!w) return false
  w.document.write(html); w.document.close(); w.focus(); setTimeout(() => w.print(), 150)
  return true
}
