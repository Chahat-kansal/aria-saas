const ESC = 0x1B
const GS  = 0x1D
const LF  = 0x0A

/**
 * M66 — the bytes each make understands. A Star printer left in its own mode ("Star Line") reads some ESC/POS commands
 * as something else: ESC d 4 feeds four lines on an Epson and is the CUT command on a Star. So the make is asked once.
 *  Epson and most others: ESC/POS reference, download4.epson.biz/sec_pubs/pos/reference_en/escpos (esc_lp, gs_cv, dle_eot, esc_exclamation).
 *  Star: "STAR Line Mode Command Specifications" rev 0.70, 3-48 to 3-54 and 5-1; TSP600/700/800 Programmer's Manual p. 1-4, 41-42.
 */
export type PrinterMake = 'epson' | 'star'
export interface PrinterCommands {
  init: number[]; left: number[]; center: number[]; right: number[]; boldOn: number[]; boldOff: number[]
  tall: number[]; big: number[]; normal: number[]; feed: (lines: number) => number[]; cut: number[]
}
export const COMMANDS: Record<PrinterMake, PrinterCommands> = {
  epson: {
    init: [ESC, 0x40], left: [ESC, 0x61, 0], center: [ESC, 0x61, 1], right: [ESC, 0x61, 2],
    boldOn: [ESC, 0x45, 1], boldOff: [ESC, 0x45, 0],
    tall: [ESC, 0x21, 0x10], big: [ESC, 0x21, 0x30], normal: [ESC, 0x21, 0], // bit 4 double height, bit 5 double width
    feed: n => [ESC, 0x64, n],
    cut: [GS, 0x56, 66, 0], // function B: feeds to the cutter first, then a partial cut
  },
  star: {
    init: [ESC, 0x40], left: [ESC, GS, 0x61, 0], center: [ESC, GS, 0x61, 1], right: [ESC, GS, 0x61, 2],
    boldOn: [ESC, 0x45], boldOff: [ESC, 0x46],
    tall: [ESC, 0x69, 1, 0], big: [ESC, 0x69, 1, 1], normal: [ESC, 0x69, 0, 0], // ESC i height width
    feed: n => [ESC, 0x61, n],
    cut: [ESC, 0x64, 3], // feeds to the cutter first, then a partial cut
  },
}

/** Asked before a job, and answered even while the printer is stopped. Sent one at a time, each answer read first. */
export const STATUS_QUESTIONS: Record<PrinterMake, number[][]> = { epson: [[0x10, 0x04, 4], [0x10, 0x04, 2]], star: [[0x05]] }
export type PrinterTrouble = 'paper' | 'cover' | 'error'
/** null = that is not an answer to this question; [] = nothing wrong. */
export function readStatus(make: PrinterMake, question: number, byte: number): PrinterTrouble[] | null {
  if (make === 'star') { // ENQ: bit 4 is always 0, bit 3 no paper, bit 2 mechanical error
    if (byte & 0x10) return null
    return byte & 0x08 ? ['paper'] : byte & 0x04 ? ['error'] : []
  }
  if ((byte & 0x93) !== 0x12) return null // bits 0 and 7 always 0, bits 1 and 4 always 1
  if (question === 0) return byte & 0x60 ? ['paper'] : [] // DLE EOT 4: bits 5 and 6, no paper
  return byte & 0x04 ? ['cover'] : byte & 0x20 ? ['paper'] : byte & 0x40 ? ['error'] : [] // DLE EOT 2
}

const PLAIN: Record<string, string> = { '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"', '\u2013': '-', '\u2014': '-', '\u2022': '*', '\u00B7': '-', '\u00D7': 'x', '\u2026': '...', '\u20AC': 'EUR', '\u00A3': 'GBP', '\u00A0': ' ', '\u2713': 'OK', '\u00DF': 'ss', '\u00E6': 'ae', '\u00F8': 'o', '\u{1F4DD}': 'NOTE:' }
/**
 * What a printer can print whatever language table it was set to: plain letters. "Café" prints as "Cafe". A letter it has
 * no plain form for (Chinese, emoji) prints as "?" and is counted, so a kitchen note can say that some of it is missing.
 */
export function plainText(text: string): { text: string; lost: number } {
  let out = '', lost = 0
  for (const ch of text.normalize('NFC')) {
    const c = ch.codePointAt(0)!
    if (c === 10 || (c >= 32 && c < 127)) { out += ch; continue }
    if (PLAIN[ch] !== undefined) { out += PLAIN[ch]; continue }
    if (c === 0xFE0F || c === 0x200D || c < 32 || c === 127) continue // invisible, and never a control code from a typed name
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    if (/^[\x20-\x7e]+$/.test(base)) out += base; else { out += '?'; lost++ }
  }
  return { text: out, lost }
}
export const textBytes = (text: string): number[] => Array.from(plainText(text).text, c => c.charCodeAt(0))
/** Whole words where they fit; a word longer than the paper is broken. Nothing is ever cut off. */
export function wrapText(text: string, width: number): string[] {
  const out: string[] = []
  for (const para of plainText(text).text.split('\n')) {
    if (para.length <= width) { out.push(para); continue } // as it was set out, spaces and all
    const indent = Math.min(/^ */.exec(para)![0].length, 8)
    let line = para.slice(0, indent)
    for (let word of para.slice(indent).split(' ')) {
      const start = line.trim() === ''
      if (!start && line.length + 1 + word.length > width) { out.push(line); line = ' '.repeat(indent) } else if (!start) line += ' '
      while (line.length + word.length > width) { const room = width - line.length; out.push(line + word.slice(0, room)); word = word.slice(room); line = ' '.repeat(indent) }
      line += word
    }
    out.push(line)
  }
  return out
}

export interface ReceiptLineItem {
  name: string
  qty: number
  unit_price: number
  line_total: number
}

export interface ReceiptInput {
  business_name: string
  abn?: string | null
  outlet_name?: string | null
  header_text?: string | null
  footer_text?: string | null
  sale_number: string
  sale_date: string
  items: ReceiptLineItem[]
  subtotal: number
  tax_breakdown?: Array<{ code: string; rate: number; tax_amount: number }>
  total: number
  payment_method?: string
  amount_tendered?: number | null
  change_due?: number | null
  loyalty_balance?: number | null
  width_mm?: 58 | 76 | 80 | 112
  paper_cut_mode?: 'full' | 'partial' | 'none'
  show_qr_code?: boolean
  show_tax_breakdown?: boolean
}

const CHARS_PER_LINE: Record<number, number> = { 58: 32, 76: 42, 80: 48, 112: 64 }

export function buildReceiptBytes(input: ReceiptInput): Uint8Array {
  const chars = CHARS_PER_LINE[input.width_mm ?? 80] ?? 48
  const out: number[] = []

  function write(s: string) { for (const c of s) out.push(c.charCodeAt(0)) }
  function center(s: string) {
    const pad = Math.max(0, Math.floor((chars - s.length) / 2))
    write(' '.repeat(pad) + s)
    out.push(LF)
  }
  function line(left: string, right: string) {
    const space = Math.max(1, chars - left.length - right.length)
    write(left + ' '.repeat(space) + right)
    out.push(LF)
  }
  function divider() { write('-'.repeat(chars)); out.push(LF) }

  // Initialize
  out.push(ESC, 0x40) // ESC @ — reset
  out.push(ESC, 0x61, 0x01) // center align

  // Header
  out.push(ESC, 0x21, 0x30) // double height/width
  center(input.business_name)
  out.push(ESC, 0x21, 0x00) // normal
  if (input.outlet_name) center(input.outlet_name)
  if (input.abn) center(`ABN ${input.abn}`)
  if (input.header_text) {
    for (const ln of input.header_text.split('\n')) center(ln)
  }
  divider()

  // Sale info — left aligned
  out.push(ESC, 0x61, 0x00)
  line(`Sale ${input.sale_number}`, input.sale_date)
  divider()

  // Items
  for (const it of input.items) {
    const qtyName = `${it.qty} x ${it.name}`.slice(0, chars - 10)
    line(qtyName, `$${(Number(it.line_total) || 0).toFixed(2)}`)
    if (it.qty > 1) {
      line(`  @ $${(Number(it.unit_price) || 0).toFixed(2)}`, '')
    }
  }
  divider()

  // Totals
  line('Subtotal', `$${(Number(input.subtotal) || 0).toFixed(2)}`)
  if (input.show_tax_breakdown && input.tax_breakdown && input.tax_breakdown.length > 0) {
    for (const t of input.tax_breakdown) {
      line(`${t.code} (${(Number(t.rate) || 0).toFixed(1)}%)`, `$${(Number(t.tax_amount) || 0).toFixed(2)}`)
    }
  }
  out.push(ESC, 0x21, 0x10) // double height for total
  line('TOTAL', `$${(Number(input.total) || 0).toFixed(2)}`)
  out.push(ESC, 0x21, 0x00)
  if (input.payment_method) line('Paid by', input.payment_method)
  if (input.amount_tendered != null) line('Tendered', `$${(Number(input.amount_tendered) || 0).toFixed(2)}`)
  if (input.change_due != null && input.change_due > 0) line('Change', `$${(Number(input.change_due) || 0).toFixed(2)}`)
  divider()

  if (input.loyalty_balance != null) {
    out.push(ESC, 0x61, 0x01)
    center(`Loyalty: ${input.loyalty_balance} pts`)
    out.push(ESC, 0x61, 0x00)
    divider()
  }

  // Footer
  if (input.footer_text) {
    out.push(ESC, 0x61, 0x01)
    for (const ln of input.footer_text.split('\n')) center(ln)
    out.push(ESC, 0x61, 0x00)
  }

  // Feed + cut
  out.push(LF, LF, LF, LF)
  if (input.paper_cut_mode === 'full') {
    out.push(GS, 0x56, 0x00)
  } else if (input.paper_cut_mode !== 'none') {
    out.push(GS, 0x56, 0x01)
  }

  return new Uint8Array(out)
}

export interface KitchenDocketItem { qty: number; name: string; options?: string[]; note?: string | null; seat?: number | null; course?: number | null }
export interface KitchenDocket { station: string; label: string | null; at: string; ref: string; items: KitchenDocketItem[]; rush?: boolean; /** An earlier try may have come out. */ again?: boolean }

/** One docket for one area. Everything that was typed is printed, wrapped over as many lines as it needs. */
export function buildKitchenTicketBytes(d: KitchenDocket, widthMm: 58 | 80 = 80, make: PrinterMake = 'epson'): Uint8Array {
  const c = COMMANDS[make], wide = widthMm === 58 ? 32 : 42, out: number[] = []
  let lost = 0
  const put = (text: string, width: number) => { lost += plainText(text).lost; for (const l of wrapText(text, width)) out.push(...textBytes(l), LF) }
  out.push(...c.init, ...c.center, ...c.big); put(d.station.toUpperCase(), wide / 2)
  if (d.label) put(d.label, wide / 2)
  out.push(...c.normal); put(`${d.at}  ${d.ref}`, wide)
  if (d.rush) { out.push(...c.big); put('RUSH', wide / 2); out.push(...c.normal) }
  if (d.again) put('PRINTED AGAIN. CHECK IT WAS NOT MADE ALREADY.', wide)
  out.push(...c.left); put('-'.repeat(wide), wide)
  let course: number | null = null
  for (const it of d.items) {
    if (it.course && it.course !== course) { course = it.course; put(`-- COURSE ${course} --`, wide) }
    out.push(...c.tall, ...c.boldOn); put(`${it.qty} x ${it.name}`, wide); out.push(...c.boldOff, ...c.normal)
    if (it.seat) put(`   Seat ${it.seat}`, wide)
    for (const o of it.options ?? []) put(`   + ${o}`, wide)
    if (it.note) { out.push(...c.boldOn); put(`   ** ${it.note}`, wide); out.push(...c.boldOff) }
  }
  if (lost > 0) { out.push(LF, ...c.boldOn); put('SOME LETTERS COULD NOT BE PRINTED (?). READ THIS ORDER ON THE SCREEN.', wide); out.push(...c.boldOff) }
  out.push(...c.feed(3), ...c.cut)
  return new Uint8Array(out)
}

/**
 * Opens a drawer plugged into the printer. Epson: ESC p, times in 2 ms steps, and the rest must be longer than the
 * pulse (it was equal). Star: ESC BEL sets the pulse in 10 ms steps, BEL fires it.
 */
export function buildDrawerPulseBytes(pulseMs: number = 60, make: PrinterMake = 'epson'): Uint8Array {
  if (make === 'star') { const n = Math.max(1, Math.min(127, Math.round(Math.max(pulseMs, 200) / 10))); return new Uint8Array([ESC, 0x07, n, n, 0x07]) }
  const t = Math.max(1, Math.min(127, Math.round(pulseMs / 2)))
  return new Uint8Array([ESC, 0x70, 0x00, t, Math.min(255, Math.max(t * 2, 100))])
}
