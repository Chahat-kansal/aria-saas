/**
 * The thermal receipt. M66: what it says is built here; the printer itself (chosen once per till, USB or serial) is in
 * lib/hardware/till-printers.ts, and what each make understands is in lib/hardware/escpos.ts.
 */

import { fitInk, rasterBytes, toInk } from '@/lib/brand/ink'
import { COMMANDS, textBytes, wrapText, plainText, type PrinterMake } from '@/lib/hardware/escpos'
import { printOn, type PrintResult } from '@/lib/hardware/till-printers'

function padRight(text: string, width: number): string {
  return text.slice(0, width).padEnd(width)
}

export interface ReceiptData {
  businessName: string
  /** The shop's black and white logo. Left off when it cannot be fetched quickly. */
  logoUrl?: string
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
  /** M80-2 — false leaves our name off. */
  poweredBy?: boolean
  discount?: number
}

/** Exactly what is sent to the printer. 42 letters across on 80 mm paper, 32 on 58 mm. */
export function receiptBytes(data: ReceiptData, make: PrinterMake = 'epson', widthMm: 58 | 80 = 80, logo: number[] | null = null): Uint8Array {
  const c = COMMANDS[make], wide = widthMm === 58 ? 32 : 42, LF = 0x0A
  const bytes: number[] = []
  const push = (...cmds: number[][]) => { for (const cmd of cmds) bytes.push(...cmd) }
  const line = (t = '') => { for (const l of wrapText(t, wide)) bytes.push(...textBytes(l), LF) }
  const divider = () => line('-'.repeat(wide))
  const twoCol = (left: string, right: string) => { const r = plainText(right).text; return padRight(plainText(left).text, wide - r.length - 1) + ' ' + r }

  // Init
  push(c.init, c.center)

  // MS-BRAND — the picture command is Epson's. A Star in its own mode would print it as rubbish, so it gets the name only.
  if (logo && make === 'epson') { for (const b of logo) bytes.push(b); push([LF]) }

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
  if (data.poweredBy !== false) line('Powered by Aria POS')
  push(c.feed(2))

  // Cut
  push(c.cut)
  return new Uint8Array(bytes)
}

/** The logo as printer dots. Null after 1.5 seconds or on any failure: a receipt never waits longer for a picture. Kept, so it is fetched once. */
let keptLogo: { url: string; bytes: number[] } | null = null
async function logoBytes(url: string | undefined): Promise<number[] | null> {
  if (!url || typeof Image === 'undefined') return null
  if (keptLogo?.url === url) return keptLogo.bytes
  try {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    await new Promise<void>((yes, no) => { const t = setTimeout(() => no(new Error('slow')), 1500); img.onload = () => { clearTimeout(t); yes() }; img.onerror = () => { clearTimeout(t); no(new Error('not loaded')) }; img.src = url })
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0)
    const ink = toInk(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height)
    if (!ink) return null
    keptLogo = { url, bytes: rasterBytes(fitInk(ink, 360, 160)) }
    return keptLogo.bytes
  } catch { return null }
}

/** On the printer this till uses. Never throws; the words are for the person at the till. */
export async function printReceipt(data: ReceiptData): Promise<PrintResult> {
  const logo = await logoBytes(data.logoUrl)
  return printOn('receipt', p => receiptBytes(data, p.make, p.width, logo))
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
