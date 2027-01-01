'use client'
import { useEffect, useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { browserCan, cannotSay, choosePrinter, kickDrawer, onTillPrinters, printTestPage, saveTillPrinters, tillPrinters, type ChosenPrinter, type PrinterJob, type TillPrinters } from '@/lib/hardware/till-printers'

const btn: React.CSSProperties = { minHeight: 44, padding: '0 14px', borderRadius: 10, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', border: '1px solid currentColor', background: 'transparent', color: 'inherit' }
const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }
const small: React.CSSProperties = { fontSize: 13, lineHeight: 1.5, opacity: 0.8, margin: '6px 0 0' }

/** The printer is picked in the browser's own window, once. */
export function PickPrinter({ job, onChosen }: { job: PrinterJob; onChosen?: () => void }) {
  const [said, setSaid] = useState<string | null>(null), can = browserCan(), no = cannotSay()
  const pick = async (how: 'usb' | 'serial') => {
    setSaid(null)
    const r = await choosePrinter(how)
    if (!r.printer) { setSaid(r.error ?? null); return }
    saveTillPrinters(job === 'receipt' ? { receipt: r.printer } : { kitchen: r.printer, docketsFrom: Date.now() })
    onChosen?.()
  }
  return (
    <div>
      {no && <p style={small}>{no}</p>}
      <div style={row}>
        {can.usb && <button type="button" style={btn} onClick={() => void pick('usb')}>USB printer</button>}
        {can.serial && <button type="button" style={btn} onClick={() => void pick('serial')}>Serial or Bluetooth printer</button>}
        {job === 'receipt' && no && <button type="button" style={btn} onClick={() => { saveTillPrinters({ receipt: { how: 'window', label: 'Print window', make: 'epson', width: 80 } }); onChosen?.() }}>Use the print window</button>}
      </div>
      {said && <p role="alert" style={{ ...small, opacity: 1 }}>{said}</p>}
    </div>
  )
}

function One({ job, printer, change }: { job: PrinterJob; printer: ChosenPrinter; change: (p: ChosenPrinter) => void }) {
  const [said, setSaid] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const run = async (what: () => Promise<{ ok: boolean; error?: string }>, ok: string) => { setBusy(true); setSaid(null); const r = await what(); setBusy(false); setSaid(r.ok ? ok : r.error ?? 'It did not work.') }
  const pick = (label: string, value: string | number, options: Array<[string | number, string]>, set: (v: string) => void) => (
    <label style={{ fontSize: 13, display: 'grid', gap: 4 }}>{label}
      <select value={value} onChange={e => set(e.target.value)} style={{ minHeight: 44, borderRadius: 10, border: '1px solid currentColor', background: 'transparent', color: 'inherit', padding: '0 10px', fontSize: 14, fontFamily: 'inherit' }}>{options.map(([v, t]) => <option key={v} value={v} style={{ color: '#111' }}>{t}</option>)}</select>
    </label>)
  if (printer.how === 'window') return <p style={small}>Receipts go through this device&apos;s print window, one press each. It cannot open a cash drawer or print by itself after a sale.</p>
  return (
    <div>
      <p style={{ margin: '4px 0 0', fontSize: 15, fontWeight: 600 }}>{printer.label} <span style={{ fontWeight: 400, opacity: 0.8 }}>({printer.how === 'usb' ? 'USB' : 'serial'})</span></p>
      <div style={{ ...row, alignItems: 'end' }}>
        {pick('Make', printer.make, [['epson', 'Epson, or works like one'], ['star', 'Star']], v => change({ ...printer, make: v as ChosenPrinter['make'], answers: undefined }))}
        {pick('Paper', printer.width, [[80, '80 mm'], [58, '58 mm']], v => change({ ...printer, width: Number(v) as 58 | 80 }))}
        {printer.how === 'serial' && pick('Speed', printer.baud ?? 9600, [9600, 19200, 38400, 57600, 115200].map(b => [b, String(b)]), v => change({ ...printer, baud: Number(v) }))}
      </div>
      <div style={row}>
        <button type="button" disabled={busy} style={btn} onClick={() => void run(() => printTestPage(job), 'Sent. Check the paper: did the test page come out whole?')}>{busy ? 'Printing…' : 'Print a test page'}</button>
        {job === 'receipt' && <button type="button" disabled={busy} style={btn} onClick={() => void run(kickDrawer, 'Sent. Did the drawer open?')}>Test the drawer</button>}
      </div>
      {said && <p role="status" style={{ ...small, opacity: 1 }}>{said}</p>}
    </div>
  )
}

/** M66 — the printers of the till you are on. Kept on this device: the browser lets one device at a time use a printer. */
export default function TillPrinterSettings() {
  const [t, setT] = useState<TillPrinters | null>(null) // read after mount: the server does not know this device
  const [again, setAgain] = useState<PrinterJob | null>(null)
  useEffect(() => { const look = () => setT({ ...tillPrinters() }); look(); return onTillPrinters(look) }, [])
  const areas = useRead<{ stations?: Array<{ station_key: string; display_name: string }> }>('/api/pos/kds/stations').data?.stations ?? []
  if (!t) return null
  const kitchen = t.kitchen === 'same' ? t.receipt : t.kitchen, thermal = !!t.receipt && t.receipt.how !== 'window'
  const box: React.CSSProperties = { borderTop: '1px solid rgba(127,127,127,0.3)', padding: '16px 0' }
  const tick = (label: string, on: boolean, set: (v: boolean) => void) => <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 14 }}><input type="checkbox" checked={on} onChange={e => set(e.target.checked)} style={{ width: 20, height: 20, flexShrink: 0 }} />{label}</label>
  const swap = (job: PrinterJob, off: Partial<TillPrinters>) => <div style={row}><button type="button" style={btn} onClick={() => setAgain(again === job ? null : job)}>{again === job ? 'Keep this one' : 'Choose another'}</button><button type="button" style={btn} onClick={() => { saveTillPrinters(off); setAgain(null) }}>Stop using it</button></div>
  return (
    <section aria-label="Printers on this till" data-added="m66" style={{ marginBottom: 28 }}>
      <h2 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>Printers on this till</h2>
      <p style={small}>Chosen once and remembered on this device. Do this on each till.</p>
      <div style={{ ...box, marginTop: 12 }}>
        <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Receipts and cash drawer</h3>
        {t.receipt && <One job="receipt" printer={t.receipt} change={p => saveTillPrinters({ receipt: p })} />}
        {thermal && tick('A cash drawer is plugged into this printer. Open it on every cash sale', t.drawer !== false, v => saveTillPrinters({ drawer: v }))}
        {thermal && tick('Print a receipt after every sale', !!t.everySale, v => saveTillPrinters({ everySale: v }))}
        {(!t.receipt || again === 'receipt') && <PickPrinter job="receipt" onChosen={() => setAgain(null)} />}
        {t.receipt && swap('receipt', { receipt: undefined, ...(t.kitchen === 'same' ? { kitchen: undefined } : {}) })}
      </div>
      <div style={box}>
        <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Kitchen dockets</h3>
        <p style={small}>Prints what the kitchen screen shows: each item goes to the area set on its product. This till has to be open, and online, for dockets to print.</p>
        {t.kitchen === 'same' && <p style={{ margin: '8px 0 0', fontSize: 15 }}>On the receipt printer.</p>}
        {t.kitchen && t.kitchen !== 'same' && <One job="kitchen" printer={t.kitchen} change={p => saveTillPrinters({ kitchen: p })} />}
        {kitchen && areas.length > 0 && (
          <fieldset style={{ border: 0, padding: 0, margin: '10px 0 0' }}><legend style={{ fontSize: 13 }}>Areas this printer does</legend>
            {areas.map(a => { const all = areas.map(x => x.station_key), on = t.stations ?? all; return <div key={a.station_key}>{tick(a.display_name, on.includes(a.station_key), v => { const next = v ? [...on, a.station_key] : on.filter(x => x !== a.station_key); saveTillPrinters({ stations: all.every(x => next.includes(x)) ? null : next }) })}</div> })}
          </fieldset>
        )}
        {(!t.kitchen || again === 'kitchen') && <><PickPrinter job="kitchen" onChosen={() => setAgain(null)} />{thermal && t.kitchen !== 'same' && <div style={row}><button type="button" style={btn} onClick={() => { saveTillPrinters({ kitchen: 'same', docketsFrom: Date.now() }); setAgain(null) }}>Use the receipt printer</button></div>}</>}
        {t.kitchen && swap('kitchen', { kitchen: undefined, stations: undefined })}
      </div>
    </section>
  )
}
