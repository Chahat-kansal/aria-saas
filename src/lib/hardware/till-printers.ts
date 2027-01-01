/**
 * M66 — the printers of THIS till: chosen once, kept on this device, found again without asking.
 *
 * On the device, not in the database: the browser gives its permission for a USB or serial printer to one device, so
 * another till could not use the choice anyway.
 *
 * What a browser can do (checked against the WebUSB and Web Serial drafts and the code that was here):
 *  - USB: Chrome and Edge on Windows, Mac, ChromeOS, Linux and Android.
 *  - Serial (also Bluetooth printers that show up as a serial port): Chrome and Edge on a computer.
 *  - iPhone, iPad, Safari and Firefox: neither. They have the device's own print window, which cannot open a drawer.
 *  - A network printer: only through the device's own print window (see NO_NETWORK_PRINTING).
 *
 * Nothing here is awaited by a sale, and nothing here throws: every job answers { ok, error } in words for the till.
 */
import './printer-client'
import { STATUS_QUESTIONS, readStatus, buildDrawerPulseBytes, COMMANDS, textBytes, type PrinterMake, type PrinterTrouble } from './escpos'

export type PrinterJob = 'receipt' | 'kitchen'
export interface ChosenPrinter {
  how: 'usb' | 'serial' | 'window'
  label: string
  make: PrinterMake
  width: 58 | 80
  vendorId?: number; productId?: number; serialNumber?: string | null
  /** Which one, when two of the same kind are plugged in. */
  nth?: number
  baud?: number
  /** It answered a question once. From then on silence means it is off. */
  answers?: boolean
}
export interface TillPrinters {
  receipt?: ChosenPrinter
  /** 'same' = the receipt printer does the kitchen dockets too. */
  kitchen?: ChosenPrinter | 'same'
  /** The areas of the kitchen screen this till prints. null = all of them. */
  stations?: string[] | null
  /** Dockets from before this moment are not printed. */
  docketsFrom?: number
  /** A drawer is plugged into the receipt printer. */
  drawer?: boolean
  /** Print a receipt after every sale without being asked. */
  everySale?: boolean
}
export interface PrintResult { ok: boolean; error?: string; trouble?: PrinterTrouble | 'none' | 'off' | 'stuck' | 'busy' | 'browser'; /** Some of it may have come out. */ partly?: boolean }

const KEY = 'aria_till_printers'
const CHANGED = 'aria-till-printers'
let cached: { raw: string | null; value: TillPrinters } = { raw: null, value: {} }
export function tillPrinters(): TillPrinters {
  let raw: string | null = null
  try { raw = window.localStorage.getItem(KEY) } catch { return cached.value }
  if (raw !== cached.raw) { try { cached = { raw, value: raw ? JSON.parse(raw) as TillPrinters : {} } } catch { cached = { raw, value: {} } } }
  return cached.value
}
export function saveTillPrinters(change: Partial<TillPrinters>) {
  const next = { ...tillPrinters(), ...change }
  for (const k of Object.keys(next) as Array<keyof TillPrinters>) if (next[k] === undefined) delete next[k]
  const raw = JSON.stringify(next)
  cached = { raw, value: next }
  try { window.localStorage.setItem(KEY, raw) } catch { console.warn('[printers] this device would not keep the choice; it holds until the page is closed') }
  window.dispatchEvent(new Event(CHANGED))
}
export function onTillPrinters(l: () => void) { window.addEventListener(CHANGED, l); window.addEventListener('storage', l); return () => { window.removeEventListener(CHANGED, l); window.removeEventListener('storage', l) } }
export const printerFor = (job: PrinterJob): ChosenPrinter | null => { const t = tillPrinters(); const p = job === 'kitchen' ? (t.kitchen === 'same' ? t.receipt : t.kitchen) : t.receipt; return p ?? null }

/* ── choosing: must be called straight from a press ── */
const nav = () => (typeof navigator === 'undefined' ? null : navigator)
export const browserCan = () => ({ usb: !!nav()?.usb, serial: !!nav()?.serial })
/** Said wherever a browser cannot do it, so nobody looks for a fault that is not there. */
export function cannotSay(): string | null {
  const can = browserCan(), n = nav()
  if (can.usb || can.serial || !n) return null
  const apple = /iPhone|iPad|iPod/.test(n.userAgent) || (/Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1)
  return apple
    ? 'An iPhone or iPad cannot send straight to a receipt printer from a web page, in any browser. Receipts go through its own print window, and it cannot open a cash drawer. For that, use the till on a computer or an Android tablet, in Chrome or Edge.'
    : 'This browser cannot send straight to a receipt printer. Use Chrome or Edge. Here, receipts go through the print window, and the cash drawer cannot be opened.'
}
const MAKER: Record<number, { name: string; make: PrinterMake }> = { 0x04b8: { name: 'Epson', make: 'epson' }, 0x0519: { name: 'Star', make: 'star' } }

export async function choosePrinter(how: 'usb' | 'serial', width: 58 | 80 = 80): Promise<{ printer?: ChosenPrinter; error?: string }> {
  const n = nav()
  try {
    if (how === 'usb') {
      if (!n?.usb) return { error: cannotSay() ?? 'This browser cannot use a USB printer. Try "Serial or Bluetooth".' }
      const d = await n.usb.requestDevice({ filters: [] })
      const same = (await n.usb.getDevices()).filter(x => x.vendorId === d.vendorId && x.productId === d.productId && (x.serialNumber ?? null) === (d.serialNumber ?? null))
      return { printer: { how, label: d.productName?.trim() || (MAKER[d.vendorId]?.name ?? 'USB') + ' printer', make: MAKER[d.vendorId]?.make ?? 'epson', width, vendorId: d.vendorId, productId: d.productId, serialNumber: d.serialNumber ?? null, nth: Math.max(0, same.indexOf(d)) } }
    }
    if (!n?.serial) return { error: cannotSay() ?? 'This browser cannot use a serial printer. Try "USB".' }
    const port = await n.serial.requestPort(), info = port.getInfo()
    const nth = Math.max(0, (await n.serial.getPorts()).filter(x => same(x, info)).indexOf(port))
    return { printer: { how, label: (info.usbVendorId ? MAKER[info.usbVendorId]?.name : null) ?? 'Serial printer', make: (info.usbVendorId ? MAKER[info.usbVendorId]?.make : null) ?? 'epson', width, vendorId: info.usbVendorId, productId: info.usbProductId, nth, baud: 9600 } }
  } catch (e) {
    const name = (e as Error).name
    if (name === 'NotFoundError' || name === 'AbortError') return { error: 'No printer was picked.' }
    return { error: 'The browser did not allow it: ' + (e as Error).message }
  }
}
const same = (p: SerialPortLike, i: { usbVendorId?: number; usbProductId?: number }) => { const x = p.getInfo(); return x.usbVendorId === i.usbVendorId && x.usbProductId === i.usbProductId }

/* ── one job at a time ── */
class Trouble extends Error { constructor(public trouble: NonNullable<PrintResult['trouble']>, message: string, public partly = false) { super(message) } }
const OPEN_MS = 6_000, ASK_MS = 700, WRITE_MS = 15_000
const within = <T,>(p: Promise<T>, ms: number, late: () => Error): Promise<T> => { let t: ReturnType<typeof setTimeout>; return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(late()), ms) })]).finally(() => clearTimeout(t)) }

interface Wire { write(b: Uint8Array): Promise<void>; /** One byte back, or null when it says nothing. */ ask(q: number[]): Promise<number | null>; close(): Promise<void> }
const NOT_THERE = 'It is not connected to this till, or it is switched off. Check the power and the cable.'

async function usbWire(p: ChosenPrinter): Promise<Wire> {
  const usb = nav()?.usb
  if (!usb) throw new Trouble('browser', cannotSay() ?? 'This browser cannot use a USB printer.')
  const found = (await usb.getDevices()).filter(d => d.vendorId === p.vendorId && d.productId === p.productId && (!p.serialNumber || d.serialNumber === p.serialNumber))
  const d = found[p.nth ?? 0] ?? found[0]
  if (!d) throw new Trouble('off', NOT_THERE)
  try {
    await d.open()
    if (d.configuration === null) await d.selectConfiguration(1)
    const all = d.configuration?.interfaces ?? []
    const out = (i: USBInterface) => i.alternates[0]?.endpoints.find(e => e.direction === 'out' && e.type === 'bulk')
    const face = all.find(i => i.alternates[0]?.interfaceClass === 7 && out(i)) ?? all.find(out)
    if (!face) throw new Trouble('error', 'That USB device is not a receipt printer.')
    await d.claimInterface(face.interfaceNumber)
    const to = out(face)!.endpointNumber, from = face.alternates[0].endpoints.find(e => e.direction === 'in' && e.type === 'bulk')?.endpointNumber
    return {
      write: async b => { const r = await d.transferOut(to, b); if (r.status !== 'ok') throw new Trouble('stuck', 'It stopped taking the print.', true) },
      ask: async q => { await d.transferOut(to, new Uint8Array(q)); if (from === undefined) return null; const r = await d.transferIn(from, 64); return r.data && r.data.byteLength > 0 ? r.data.getUint8(r.data.byteLength - 1) : null },
      close: async () => { await d.releaseInterface(face.interfaceNumber).catch(() => {}); await d.close() },
    }
  } catch (e) {
    await d.close().catch(() => {})
    if (e instanceof Trouble) throw e
    // Windows gives its own printer driver the device, and then no web page can have it.
    throw new Trouble('busy', /access|claim|denied|busy/i.test((e as Error).message + (e as Error).name)
      ? 'Something else on this device is using it. Close other tills and programs. On Windows the printer must use the "WinUSB" driver, or be set up as a serial port.' : NOT_THERE)
  }
}

async function serialWire(p: ChosenPrinter): Promise<Wire> {
  const serial = nav()?.serial
  if (!serial) throw new Trouble('browser', cannotSay() ?? 'This browser cannot use a serial printer.')
  const found = (await serial.getPorts()).filter(x => same(x, { usbVendorId: p.vendorId, usbProductId: p.productId }))
  const port = found[p.nth ?? 0] ?? found[0]
  if (!port) throw new Trouble('off', NOT_THERE)
  try { await port.open({ baudRate: p.baud ?? 9600 }) }
  catch (e) { throw new Trouble((e as Error).name === 'InvalidStateError' ? 'busy' : 'off', (e as Error).name === 'InvalidStateError' ? 'Another window of the till is using it. Close that window.' : NOT_THERE) }
  const put = async (b: Uint8Array) => { const w = port.writable!.getWriter(); try { await w.write(b); await w.ready } finally { w.releaseLock() } }
  return {
    write: put,
    ask: async q => {
      await put(new Uint8Array(q))
      if (!port.readable) return null
      const r = port.readable.getReader(), t = setTimeout(() => void r.cancel().catch(() => {}), ASK_MS) // cancelling is the only way to stop waiting
      try { const { value } = await r.read(); return value?.length ? value[value.length - 1] : null } finally { clearTimeout(t); r.releaseLock() }
    },
    close: () => port.close(),
  }
}

const WORDS: Record<PrinterTrouble, string> = {
  paper: 'It is out of paper. Put in a new roll.',
  cover: 'Its cover is open. Close it.',
  error: 'It reports an error. Check the paper, the cover and the cutter, then switch it off and on.',
}
async function check(w: Wire, p: ChosenPrinter): Promise<{ answered: boolean; trouble: PrinterTrouble | null }> {
  let answered = false
  for (const [i, q] of STATUS_QUESTIONS[p.make].entries()) {
    const byte = await within(w.ask(q), ASK_MS + 200, () => new Error('quiet')).catch(() => null)
    const said = byte === null ? null : readStatus(p.make, i, byte)
    if (said === null) break // it does not talk; asking again only costs time
    answered = true
    if (said.length) return { answered, trouble: said[0] }
  }
  return { answered, trouble: null }
}

let line: Promise<unknown> = Promise.resolve()
/** The only way anything reaches a printer. Asks how it is, sends, and asks again: paper that ran out half way is said. */
export function sendToPrinter(p: ChosenPrinter, bytes: Uint8Array): Promise<PrintResult> {
  const job = line.then(async (): Promise<PrintResult> => {
    let w: Wire | null = null, sent = false
    try {
      w = await within(p.how === 'usb' ? usbWire(p) : serialWire(p), OPEN_MS, () => new Trouble('off', NOT_THERE))
      const before = await check(w, p)
      if (before.trouble) throw new Trouble(before.trouble, WORDS[before.trouble])
      if (!before.answered && p.answers) throw new Trouble('off', 'It does not answer. Check that it is switched on.')
      if (before.answered && !p.answers) remember(p)
      sent = true
      await within(w.write(bytes), WRITE_MS, () => new Trouble('stuck', 'It did not take the print. Check that it is on, has paper and is not showing a red light.', true))
      if (before.answered) { const after = await check(w, p); if (after.trouble) throw new Trouble(after.trouble, WORDS[after.trouble], true) }
      return { ok: true }
    } catch (e) {
      const t = e instanceof Trouble ? e : new Trouble('off', 'The connection to it was lost. Check the power and the cable.')
      if (!(e instanceof Trouble)) console.warn('[printers]', (e as Error).message)
      return { ok: false, error: t.message, trouble: t.trouble, partly: sent || t.partly }
    } finally { await within(w?.close() ?? Promise.resolve(), 2_000, () => new Error('slow')).catch(() => {}) }
  })
  line = job.catch(() => {})
  return job
}
function remember(p: ChosenPrinter) {
  const t = tillPrinters(), is = (x?: ChosenPrinter | 'same') => !!x && x !== 'same' && x.how === p.how && x.label === p.label && x.vendorId === p.vendorId && x.nth === p.nth
  saveTillPrinters({ ...(is(t.receipt) ? { receipt: { ...t.receipt!, answers: true } } : {}), ...(is(t.kitchen) ? { kitchen: { ...(t.kitchen as ChosenPrinter), answers: true } } : {}) })
}

export async function printOn(job: PrinterJob, make: (p: ChosenPrinter) => Uint8Array): Promise<PrintResult> {
  const p = printerFor(job)
  if (!p) return { ok: false, trouble: 'none', error: cannotSay() ?? 'No printer is chosen on this till yet.' }
  if (p.how === 'window') return { ok: false, trouble: 'browser', error: cannotSay() ?? 'This till prints through the print window.' }
  try { return await sendToPrinter(p, make(p)) } catch (e) { return { ok: false, trouble: 'error', error: (e as Error).message } }
}

/** Opens the drawer plugged into the receipt printer. */
export async function kickDrawer(): Promise<PrintResult> {
  const p = printerFor('receipt')
  if (!p || p.how === 'window') return { ok: false, trouble: 'none', error: cannotSay() ?? 'The drawer opens through the receipt printer, and no printer is chosen on this till yet.' }
  return printOn('receipt', x => buildDrawerPulseBytes(60, x.make))
}

/** What it says is what it proves: the name, the width, both sizes, the cut. */
export function testPage(p: ChosenPrinter, title: string): Uint8Array {
  const c = COMMANDS[p.make], w = p.width === 58 ? 32 : 42, ln = (t: string) => [...textBytes(t), 0x0A]
  return new Uint8Array([
    ...c.init, ...c.center, ...c.tall, ...ln('TEST PAGE'), ...c.normal, ...ln(title), ...ln(new Date().toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })),
    ...c.left, ...ln('-'.repeat(w)), ...ln('The line above should fill the paper'), ...ln('and fit on one line. If it does not,'), ...ln('change the paper width in the settings.'),
    ...c.boldOn, ...ln('This line is bold.'), ...c.boldOff, ...ln('Flat White' + ' '.repeat(w - 15) + '$4.50'), ...c.feed(2), ...c.cut,
  ])
}
export const printTestPage = (job: PrinterJob) => printOn(job, p => testPage(p, job === 'kitchen' ? 'Kitchen printer' : 'Receipt printer'))
