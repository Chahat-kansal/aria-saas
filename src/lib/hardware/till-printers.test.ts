// @vitest-environment jsdom
/**
 * M66 — what reaches the printer, byte for byte, and what the till says when it cannot.
 * The expected bytes are copied from the makers' own command lists (links in escpos.ts), not from the code.
 * No real printer was used: these prove what is sent, not what comes out.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildDrawerPulseBytes, buildKitchenTicketBytes, plainText, readStatus, wrapText } from './escpos'
import { receiptBytes, printReceipt } from '@/lib/pos/escpos'
import { choosePrinter, cannotSay, kickDrawer, printTestPage, saveTillPrinters, tillPrinters } from './till-printers'

const hex = (b: Uint8Array | number[]) => Array.from(b, x => x.toString(16).padStart(2, '0')).join(' ')
const RECEIPT = { businessName: 'Café Zoë', receiptNumber: 'S-9', date: 'today', items: [{ name: 'Flat White', qty: 1, price: 4.5 }], subtotal: 4.09, tax: 0.41, total: 4.5, paymentMethod: 'cash' }

/** A USB printer that answers like an Epson: DLE EOT 4 then DLE EOT 2. */
function fakeUsb(o: { paper?: boolean; cover?: boolean; silent?: boolean; hang?: boolean; plugged?: boolean; vendorId?: number } = {}) {
  const got: number[][] = [], asked = { picks: 0 }
  let reply: number | null = null
  const dev = {
    productName: 'TM-m30', vendorId: o.vendorId ?? 0x04b8, productId: 0x0e28, serialNumber: 'X1', configuration: { interfaces: [
      { interfaceNumber: 0, alternates: [{ interfaceClass: 255, endpoints: [] }] },
      { interfaceNumber: 1, alternates: [{ interfaceClass: 7, endpoints: [{ direction: 'out', type: 'bulk', endpointNumber: 1 }, { direction: 'in', type: 'bulk', endpointNumber: 2 }] }] }] },
    claimed: [] as number[],
    open: async () => {}, close: async () => {}, selectConfiguration: async () => {}, releaseInterface: async () => {}, claimInterface: async (n: number) => { dev.claimed.push(n) },
    transferOut: async (_e: number, d: Uint8Array) => {
      const b = Array.from(d)
      if (b[0] === 0x10 && b[1] === 0x04) { reply = b[2] === 4 ? (o.paper === false ? 0x72 : 0x12) : o.cover ? 0x16 : 0x12; return { status: 'ok' as const } }
      if (b.length === 1 && b[0] === 0x05) { reply = o.paper === false ? 0x28 : 0x20; return { status: 'ok' as const } }
      if (o.hang) return new Promise<never>(() => {})
      got.push(b); return { status: 'ok' as const }
    },
    transferIn: async () => { if (o.silent || reply === null) return new Promise<never>(() => {}); const r = reply; reply = null; return { status: 'ok' as const, data: new DataView(new Uint8Array([r]).buffer) } },
  }
  Object.defineProperty(navigator, 'usb', { configurable: true, value: { requestDevice: async () => { asked.picks++; return dev }, getDevices: async () => (o.plugged === false ? [] : [dev]) } })
  return { got, asked, dev }
}
const choose = async () => { const r = await choosePrinter('usb'); saveTillPrinters({ receipt: r.printer }) }
beforeEach(() => { localStorage.clear(); tillPrinters(); Object.defineProperty(navigator, 'usb', { configurable: true, value: undefined }); Object.defineProperty(navigator, 'serial', { configurable: true, value: undefined }); vi.useRealTimers() })

describe('the bytes, against the makers\' command lists', () => {
  it('drawer: Epson ESC p m t1 t2 with t2 longer than t1; Star ESC BEL n1 n2 then BEL', () => {
    expect(hex(buildDrawerPulseBytes(60))).toBe('1b 70 00 1e 64')      // pin 2, 30 x 2 ms on, 100 x 2 ms off
    expect(hex(buildDrawerPulseBytes(60, 'star'))).toBe('1b 07 14 14 07') // 20 x 10 ms, the power-up value, then fire
  })
  it('a receipt starts, sets the size and cuts the way each make reads it', () => {
    const e = hex(receiptBytes(RECEIPT)), s = hex(receiptBytes(RECEIPT, 'star'))
    expect(e.startsWith('1b 40 1b 61 01 1b 21 10 1b 45 01 43 61 66 65 20 5a 6f 65 0a')).toBe(true) // ESC @, ESC a 1, ESC ! 10, ESC E 1, "Cafe Zoe"
    expect(e.endsWith('1b 64 02 1d 56 42 00')).toBe(true)              // ESC d 2 feeds, GS V 66 0 feeds to the cutter and cuts
    expect(s.startsWith('1b 40 1b 1d 61 01 1b 69 01 00 1b 45 43 61')).toBe(true) // ESC GS a 1, ESC i 1 0 (double height), ESC E
    expect(s.endsWith('1b 61 02 1b 64 03')).toBe(true)                 // ESC a 2 feeds, ESC d 3 feeds and cuts
    // On a Star, ESC d is the cutter: it may only be there once, at the end. GS V is not in its list at all.
    expect(s.split('1b 64').length).toBe(2); expect(s).not.toContain('1d 56')
  })
  it('status: paper out, cover open, and noise that is not an answer', () => {
    expect(readStatus('epson', 0, 0x12)).toEqual([]); expect(readStatus('epson', 0, 0x72)).toEqual(['paper'])
    expect(readStatus('epson', 0, 0x1e)).toEqual([]) // near the end is not the end
    expect(readStatus('epson', 1, 0x16)).toEqual(['cover']); expect(readStatus('epson', 1, 0x52)).toEqual(['error'])
    expect(readStatus('epson', 0, 0xff)).toBeNull()
    expect(readStatus('star', 0, 0x28)).toEqual(['paper']); expect(readStatus('star', 0, 0x20)).toEqual([]); expect(readStatus('star', 0, 0x24)).toEqual(['error'])
  })
  it('a typed name can never send a command, and nothing is cut off', () => {
    expect(plainText('a\x1bp\x00b').text).toBe('apb')
    expect(plainText('Jalapeño “hot” – 2×').text).toBe('Jalapeno "hot" - 2x')
    expect(wrapText('no nuts please, she is allergic', 12).every(l => l.length <= 12)).toBe(true)
    expect(wrapText('no nuts please, she is allergic', 12).join(' ')).toBe('no nuts please, she is allergic')
    const long = String.fromCharCode(...receiptBytes({ ...RECEIPT, items: [{ name: 'Slow roasted lamb shoulder with everything on it and more', qty: 2, price: 30 }] }))
    expect(long.replace(/\s+/g, ' ')).toContain('shoulder'); expect(long).toContain('more')
    expect(long.split('\n').every(l => l.replace(/\x1b(\x21|\x45|\x61|\x64)./g, '').length <= 48)).toBe(true)
  })
  it('a kitchen note with letters the printer does not have says so', () => {
    const d = { station: 'Kitchen', label: 'Table 4', at: '1:05 pm', ref: '#AB12', items: [{ qty: 2, name: 'Toast', options: ['No butter'], note: '不要花生', seat: 2 }] }
    const t = String.fromCharCode(...buildKitchenTicketBytes(d))
    expect(t).toContain('KITCHEN'); expect(t).toContain('2 x Toast'); expect(t).toContain('+ No butter'); expect(t).toContain('Seat 2')
    expect(t).toContain('** ????'); expect(t).toContain('SOME LETTERS COULD NOT BE PRINTED')
    expect(String.fromCharCode(...buildKitchenTicketBytes({ ...d, items: [{ qty: 1, name: 'Tea' }] }))).not.toContain('SOME LETTERS')
  })
})

describe('the printer of this till', () => {
  it('is picked once; every receipt after that asks nobody', async () => {
    const u = fakeUsb(); await choose()
    expect(await printReceipt(RECEIPT)).toEqual({ ok: true }); expect(await printReceipt(RECEIPT)).toEqual({ ok: true })
    expect(u.asked.picks).toBe(1); expect(u.got).toHaveLength(2)
    expect(hex(u.got[0])).toBe(hex(receiptBytes(RECEIPT))); expect(u.dev.claimed[0]).toBe(1) // the printer part of the device, not part 0
  })
  it('knows a Star by itself, and sends a Star receipt', async () => {
    const u = fakeUsb({ vendorId: 0x0519 }); await choose(); expect(tillPrinters().receipt?.make).toBe('star')
    await printReceipt(RECEIPT); expect(hex(u.got[0])).toBe(hex(receiptBytes(RECEIPT, 'star')))
  })
  it.each([['out of paper', { paper: false }, 'out of paper'], ['cover open', { cover: true }, 'cover is open'], ['not plugged in', { plugged: false }, 'switched off']])('%s: says so, and sends nothing', async (_n, o, words) => {
    fakeUsb(); await choose(); const u = fakeUsb(o)
    const r = await printReceipt(RECEIPT)
    expect(r.ok).toBe(false); expect(r.error).toContain(words); expect(u.got).toEqual([])
  })
  it('one that used to answer and is silent is off; one that never answered is still printed on', async () => {
    fakeUsb(); await choose(); await printReceipt(RECEIPT); expect(tillPrinters().receipt?.answers).toBe(true)
    let u = fakeUsb({ silent: true }); expect((await printReceipt(RECEIPT)).error).toContain('switched on'); expect(u.got).toEqual([])
    localStorage.clear(); u = fakeUsb({ silent: true }); await choose()
    expect((await printReceipt(RECEIPT)).ok).toBe(true); expect(u.got).toHaveLength(1)
  })
  it('one that stops taking the print gives up, and says some may have come out', async () => {
    fakeUsb(); await choose(); fakeUsb({ hang: true }); vi.useFakeTimers()
    const p = printReceipt(RECEIPT); await vi.advanceTimersByTimeAsync(20_000)
    expect(await p).toMatchObject({ ok: false, trouble: 'stuck', partly: true })
  })
  it('the drawer: the pulse and nothing else; no printer, no drawer', async () => {
    expect((await kickDrawer()).ok).toBe(false)
    const u = fakeUsb(); await choose(); expect(await kickDrawer()).toEqual({ ok: true }); expect(hex(u.got[0])).toBe('1b 70 00 1e 64')
  })
  it('a serial printer is found again too, at its own speed', async () => {
    const got: number[][] = [], opened: number[] = []; let picks = 0
    const port = { getInfo: () => ({ usbVendorId: 0x067b, usbProductId: 0x2303 }), open: async (o: { baudRate: number }) => { opened.push(o.baudRate) }, close: async () => {}, readable: null, writable: { getWriter: () => ({ write: async (b: Uint8Array) => { got.push(Array.from(b)) }, ready: Promise.resolve(), releaseLock: () => {} }) } }
    Object.defineProperty(navigator, 'serial', { configurable: true, value: { requestPort: async () => { picks++; return port }, getPorts: async () => [port] } })
    const r = await choosePrinter('serial'); saveTillPrinters({ receipt: { ...r.printer!, baud: 38400 } })
    expect(await printTestPage('receipt')).toEqual({ ok: true }); expect(await kickDrawer()).toEqual({ ok: true })
    expect(picks).toBe(1); expect(opened).toEqual([38400, 38400]); expect(hex(got[got.length - 1])).toBe('1b 70 00 1e 64')
  })
  it('a browser that cannot do it is told so, an iPhone by name', () => {
    expect(cannotSay()).toContain('Use Chrome or Edge')
    const ua = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)')
    expect(cannotSay()).toContain('iPhone or iPad cannot'); ua.mockRestore()
    fakeUsb(); expect(cannotSay()).toBeNull()
  })
})
