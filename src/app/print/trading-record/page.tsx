'use client'
/** M93h / V10 — the owner's trading record: print it, save it, or share it with a link that ends. Sharing puts a code and a QR on the paper, so the reader can check it against the shop's copy. */
import { Suspense, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import QRCode from 'qrcode'
import { saveFetch } from '@/lib/api/save-fetch'
import { csvCell } from '@/lib/customers/csv-columns'
import { runRead } from '@/lib/query/client'
import { formatAuDate } from '@/lib/date-au'
import { SHEET, TradingRecordBody } from '@/components/money/TradingRecordBody'
import type { TradingRecord } from '@/lib/money/trading-record'
import type { Listed } from '@/lib/money/trading-record-store'

const button = { minHeight: 44, padding: '0 18px', fontSize: 15, fontFamily: 'inherit', background: '#fff', color: '#000', border: '1px solid #000', borderRadius: 6, cursor: 'pointer' } as const, day = (iso: string) => formatAuDate(iso.slice(0, 10))
interface Made { url: string; code: string; expires_at: string; qr: string }
function csv(r: TradingRecord, m: Made | null): string {
  const line = (l: string, x: TradingRecord['totals']) => [l, x.days, x.sales, x.refunds, x.gst, x.net, x.transactions]
  return '\uFEFF' + [[r.business.name, `Trading record ${r.from} to ${r.to}`], ...(m ? [['Check code', m.code], ['Check it at', m.url]] : []), ['Month', 'Trading days', 'Sales', 'Refunds', 'GST', 'After refunds and GST', 'Number of sales'], ...r.months.map(x => line(x.label, x)), line('Total', r.totals)].map(x => x.map(csvCell).join(',')).join('\n')
}
function Record() {
  const id = useSearchParams().get('business_id') ?? '', [months, setMonths] = useState(24), [days, setDays] = useState(30), [r, setR] = useState<TradingRecord | null>(null), [shared, setShared] = useState<Listed[]>([]), [made, setMade] = useState<Made | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), [said, setSaid] = useState('')
  const load = useCallback(async () => {
    setR(null); setMade(null); setError(null); setSaid('')
    try { const d = await runRead<{ record: TradingRecord; shared: Listed[] }>(`/api/money/trading-record?business_id=${encodeURIComponent(id)}&months=${months}`, { what: 'the record', timeoutMs: 120_000 }); setR(d.record); setShared(d.shared) }
    catch (e) { setError((e as { status?: number }).status === 403 ? 'Only the business owner can make this record.' : 'The record could not be made just now. None of it is shown, so nothing is missing without you knowing.') }
  }, [id, months])
  useEffect(() => { void load() }, [load])
  const send = (method: string, body: object) => saveFetch('/api/money/trading-record', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: id, ...body }) })
  const share = async () => {
    setBusy(true); const a = await send('POST', { months, days }); setBusy(false); if (!a.ok) return
    const d = await a.json() as { record: TradingRecord; url: string; code: string; expires_at: string; shared: Listed[] }
    setR(d.record); setShared(d.shared); setMade({ url: d.url, code: d.code, expires_at: d.expires_at, qr: await QRCode.toDataURL(d.url, { width: 480, margin: 1 }) }); setSaid('The link is ready. It is shown only now, so copy it or print the page before you leave.')
  }
  const stop = async (x: string) => { const a = await send('DELETE', { id: x }); if (a.ok) { setShared((await a.json() as { shared: Listed[] }).shared); setSaid('That link no longer opens.') } }
  const copy = async () => { try { await navigator.clipboard.writeText(made!.url); setSaid('Copied.') } catch { setSaid('Copying is blocked in this browser. Press and hold the link instead.') } }
  const save = () => { if (!r) return; const u = URL.createObjectURL(new Blob([csv(r, made)], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a'); a.href = u; a.download = `trading-record-${r.from}-to-${r.to}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000) }
  const live = shared.filter(s => !s.stopped && Date.parse(s.expires_at) > Date.now())
  return (
    <div style={{ background: '#fff', color: '#000', minHeight: '100vh', fontFamily: 'Arial, sans-serif', fontSize: 15, padding: '24px 16px', boxSizing: 'border-box' }}>
      <style>{SHEET}</style>
      <div style={{ maxWidth: 820, margin: '0 auto' }}>
        <div className="no-print" style={{ borderBottom: '1px solid #ccc', paddingBottom: 18, marginBottom: 22 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <select aria-label="How many months" value={months} onChange={e => setMonths(Number(e.target.value))} style={button}><option value={6}>Last 6 months</option><option value={12}>Last 12 months</option><option value={24}>Last 24 months</option></select>
            <button type="button" style={button} disabled={!r} onClick={() => window.print()}>Print or save as PDF</button>
            <button type="button" style={button} disabled={!r} onClick={save}>Save as a spreadsheet</button>
          </div>
          <p style={{ margin: '18px 0 10px', lineHeight: 1.5 }}>Sending it to someone? Make a link first. It puts a code on the paper, and they can open the link to see your figures and compare. Anyone with the link can read this page until it ends.</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <select aria-label="How long the link works" value={days} onChange={e => setDays(Number(e.target.value))} style={button}><option value={7}>Works for 7 days</option><option value={30}>Works for 30 days</option><option value={90}>Works for 90 days</option></select>
            <button type="button" style={{ ...button, background: '#000', color: '#fff' }} disabled={!r || busy} onClick={() => void share()}>{busy ? 'Making it…' : 'Make a link and code'}</button>
            {made && <button type="button" style={button} onClick={() => void copy()}>Copy the link</button>}
          </div>
          <p role="status" style={{ margin: said ? '12px 0 0' : 0, lineHeight: 1.5 }}>{said}</p>
          {live.length > 0 && <div data-shared style={{ marginTop: 16 }}><b>Links that work now</b>{live.map(s => <div key={s.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', borderTop: '1px solid #ddd', padding: '8px 0', marginTop: 8 }}><span>{s.code}, made {day(s.made_at)}, ends {day(s.expires_at)}</span><button type="button" style={button} onClick={() => void stop(s.id)}>Stop this link</button></div>)}</div>}
        </div>
        {error ? <p role="alert">{error} <button type="button" style={button} onClick={() => void load()}>Try again</button></p> : !r ? <p role="status">Adding up your records. A busy shop can take a minute…</p> : <>
          <TradingRecordBody r={r} />
          {made && <section data-check style={{ marginTop: 26, borderTop: '1px solid #000', paddingTop: 14, display: 'flex', gap: 16, alignItems: 'flex-start', breakInside: 'avoid' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={made.qr} alt="QR code that opens the shop’s own copy" width={110} height={110} />
            <div style={{ minWidth: 0 }}><b>Check this copy</b><p style={{ margin: '4px 0 0', lineHeight: 1.5 }}>Code {made.code}. Scan this or open the link to see the shop’s own copy, and compare the figures. It works until {day(made.expires_at)}.</p><p style={{ margin: '4px 0 0', fontSize: 12, overflowWrap: 'anywhere' }}>{made.url}</p></div>
          </section>}
        </>}
      </div>
    </div>
  )
}
export default function TradingRecordPage() { return <Suspense fallback={null}><Record /></Suspense> }
