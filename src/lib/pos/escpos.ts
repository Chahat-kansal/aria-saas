/**
 * The thermal receipt. M66: what it says is built here; the printer itself (chosen once per till, USB or serial) is in
 * lib/hardware/till-printers.ts, and what each make understands is in lib/hardware/escpos.ts.
 */

import { COMMANDS, textBytes, wrapText, plainText, type PrinterMake } from '@/lib/hardware/escpos'
import { printOn, type PrintResult } from '@/lib/hardware/till-printers'

function padRight(text: string, width: number): string {
  return text.slice(0, width).padEnd(width)
}

export interface ReceiptData {
  businessName: string
  businessAddress?: string
  businessPhone?: string
  businessAbn?: string
  receiptNumber: string
  date: string
  cashier?: string
  items: Array<{ name: string; qty: number; price: number; discount?: number }>
  subtotal: number
  tax: number
  total: number
  tip?: number
  paymentMethod: string
  amountTendered?: number
  change?: number
  loyaltyPoints?: number
  footerText?: string
  /** From buildInvoice(). */
  title?: string
  buyer?: string
  taxNote?: string
  hideTax?: boolean
  discount?: number
}

/** Exactly what is sent to the printer. 42 letters across on 80 mm paper, 32 on 58 mm. */
export function receiptBytes(data: ReceiptData, make: PrinterMake = 'epson', widthMm: 58 | 80 = 80): Uint8Array {
  const c = COMMANDS[make], wide = widthMm === 58 ? 32 : 42, LF = 0x0A
  const bytes: number[] = []
  const push = (...cmds: number[][]) => { for (const cmd of cmds) bytes.push(...cmd) }
  const line = (t = '') => { for (const l of wrapText(t, wide)) bytes.push(...textBytes(l), LF) }
  const divider = () => line('-'.repeat(wide))
  const twoCol = (left: string, right: string) => { const r = plainText(right).text; return padRight(plainText(left).text, wide - r.length - 1) + ' ' + r }

  // Init
  push(c.init, c.center)

  // Business header
  push(c.tall, c.boldOn)
  line(data.businessName)
  push(c.normal, c.boldOff)
  if (data.businessAddress) line(data.businessAddress)
  if (data.businessPhone) line(data.businessPhone)
  if (data.businessAbn) line(`ABN: ${data.businessAbn}`)
  push([LF])

  divider()
  push(c.left)
  if (data.title) { push(c.center, c.boldOn); line(data.title.toUpperCase()); push(c.boldOff, c.left) }
  line(`Receipt: #${data.receiptNumber}`)
  line(`Date:    ${data.date}`)
  if (data.cashier) line(`Cashier: ${data.cashier}`)
  if (data.buyer) line(`Sold to: ${data.buyer}`)
  divider()

  // Items
  for (const item of data.items) {
    const left = `${item.qty}x ${item.name}`
    const right = `$${item.price.toFixed(2)}`
    const [first, ...more] = wrapText(left, wide - right.length - 1) // a long name goes over more lines; it was cut off
    line(twoCol(first, right)); for (const m of more) line('   ' + m)
    if (item.discount && item.discount > 0) {
      line(twoCol('  Discount', `-$${item.discount.toFixed(2)}`))
    }
  }

  divider()

  // Totals
  push(c.right)
  if (data.discount) line(twoCol('Discount:', `-$${data.discount.toFixed(2)}`))
  if (!data.hideTax) {
    line(twoCol('Before GST:', `$${data.subtotal.toFixed(2)}`))
    line(twoCol('GST included:', `$${data.tax.toFixed(2)}`))
  }
  if (data.taxNote) line(data.taxNote)
  push(c.tall, c.boldOn)
  line(twoCol('TOTAL:', `$${data.total.toFixed(2)}`))
  push(c.normal, c.boldOff)
  push([LF])

  // Payment
  if ((data.tip ?? 0) > 0) line(twoCol('Tip:', `$${data.tip!.toFixed(2)}`))
  line(twoCol(`${data.paymentMethod.toUpperCase()}:`, `$${(data.total + (data.tip ?? 0)).toFixed(2)}`))
  if (data.amountTendered) line(twoCol('Tendered:', `$${data.amountTendered.toFixed(2)}`))
  if (data.change && data.change > 0) line(twoCol('Change:', `$${data.change.toFixed(2)}`))

  if (data.loyaltyPoints) {
    push([LF])
    line(twoCol('Loyalty points earned:', `+${data.loyaltyPoints}`))
  }

  // Footer
  push([LF], c.center)
  divider()
  push(c.boldOn)
  line(data.footerText ?? 'Thank you for your business!')
  push(c.boldOff)
  line('Powered by Aria POS')
  push(c.feed(2))

  // Cut
  push(c.cut)
  return new Uint8Array(bytes)
}

/** On the printer this till uses. Never throws; the words are for the person at the till. */
export async function printReceipt(data: ReceiptData): Promise<PrintResult> {
  return printOn('receipt', p => receiptBytes(data, p.make, p.width))
}

/** Test print — just prints a test receipt to verify connection */
export async function testPrint(): Promise<PrintResult> {
  return printReceipt({
    businessName: 'TEST PRINT',
    receiptNumber: '000',
    date: new Date().toLocaleString('en-AU'),
    items: [{ name: 'Test Item', qty: 1, price: 1.00 }],
    subtotal: 0.91,
    tax: 0.09,
    total: 1.00,
    paymentMethod: 'EFTPOS',
    footerText: 'This printer works',
  })
}
