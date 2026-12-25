'use client'
/** Export, Import and Merge on the till's customer page. The importing and the merging are done by the same two routes the dashboard uses. */
import { useMemo, useRef, useState } from 'react'
import Papa from 'papaparse'
import CatchInput from '@/components/catch/CatchInput'
import { useBusiness } from '@/components/providers/BusinessProvider'
import { saveFetch } from '@/lib/api/save-fetch'
import { reportBrowserExport } from '@/lib/security/export-beacon'
import { COLUMN_CHOICES, csvCell, guessColumns, likelyTwins, toCustomerRows, type Column } from '@/lib/customers/csv-columns'

export interface ToolCustomer { id: string; name: string; phone: string | null; email: string | null; spent: number; visits: number; points: number; group: string | null }
const btn: React.CSSProperties = { padding: '8px 14px', borderRadius: 6, border: 'none', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' }
const big: React.CSSProperties = { ...btn, minHeight: 48, padding: '0 18px', fontSize: 15, fontWeight: 600 }, go: React.CSSProperties = { ...big, background: 'rgb(0, 106, 255)', color: '#fff' }
const field: React.CSSProperties = { width: '100%', minHeight: 44, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-default)', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 15, fontFamily: 'inherit', boxSizing: 'border-box' }
const small: React.CSSProperties = { fontSize: 13, color: 'var(--text-secondary)', margin: '4px 0 0' }

export default function CustomerTools({ all, shown, onDone }: { all: ToolCustomer[]; shown: ToolCustomer[]; onDone: () => void }) {
  const bid = useBusiness()?.id ?? null, file = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState<null | 'import' | 'merge'>(null), [busy, setBusy] = useState(false), [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null)
  const [rows, setRows] = useState<Array<Record<string, string>>>([]), [map, setMap] = useState<Record<string, Column>>({})
  const [keep, setKeep] = useState(''), [fold, setFold] = useState('')
  const twins = useMemo(() => (open === 'merge' ? likelyTwins(all).slice(0, 6) : []), [open, all])
  const ready = useMemo(() => toCustomerRows(rows, map), [rows, map]), a = all.find(c => c.id === keep), b = all.find(c => c.id === fold)
  const show = (w: 'import' | 'merge') => { setSaid(null); setRows([]); setMap({}); setKeep(''); setFold(''); setOpen(w) }

  function exportCsv() {
    const csv = [['Name', 'Phone', 'Email', 'Group', 'Spent', 'Visits', 'Points'], ...shown.map(c => [c.name, c.phone, c.email, c.group, c.spent.toFixed(2), c.visits, c.points])].map(r => r.map(csvCell).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })), link = document.createElement('a')
    link.href = url; link.download = 'customers.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
    reportBrowserExport({ businessId: bid, kind: 'customers', rowCount: shown.length, source: 'POS customers CSV download' })
  }
  function read(f: File) {
    setSaid(null)
    Papa.parse<Record<string, string>>(f, { header: true, skipEmptyLines: true, error: () => setSaid({ text: 'This file could not be read. Save it as a CSV and try again.', bad: true }),
      complete: r => { const heads = (r.meta.fields ?? []).filter(Boolean); if (!heads.length || !r.data.length) { setSaid({ text: 'There are no customers in this file.', bad: true }); return } setRows(r.data); setMap(guessColumns(heads)) } })
  }
  const send = async (url: string, body: unknown, done: (d: { imported?: number; skipped?: number }) => string) => {
    if (busy) return; setBusy(true); setSaid(null)
    const r = await saveFetch(url, { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null), d = await r?.json().catch(() => null)
    setBusy(false); if (!r?.ok) { setSaid({ text: d?.error ?? 'This was not saved. Check the connection and try again.', bad: true }); return }
    setSaid({ text: done(d ?? {}) }); setRows([]); setKeep(''); setFold(''); onDone()
  }
  const doImport = () => send('/api/customers/import-run', { businessId: bid, mapping: Object.fromEntries([...new Set(ready.flatMap(r => Object.keys(r)))].map(k => [k, k])), rows: ready }, d => `${d.imported ?? 0} added.${d.skipped ? ` ${d.skipped} were already here, so they were left alone.` : ''}`)
  const doMerge = () => send('/api/customers/merge', { business_id: bid, primary_id: keep, secondary_id: fold }, () => `Done. ${a?.name ?? 'The customer'} now has both histories.`)
  const who = (c: ToolCustomer) => `${c.name}${c.phone ? `, ${c.phone}` : c.email ? `, ${c.email}` : ''} (${c.visits} visits)`

  return <>
    <button type="button" style={btn} disabled={!shown.length} onClick={exportCsv}>↑ Export</button><button type="button" style={btn} onClick={() => show('import')}>↓ Import</button><button type="button" style={btn} disabled={all.length < 2} onClick={() => show('merge')}>⊗ Merge</button>
    {open && <div role="dialog" aria-modal="true" aria-label={open === 'import' ? 'Import customers' : 'Merge two customers'} onClick={() => !busy && setOpen(null)} onKeyDown={e => { if (e.key === 'Escape' && !busy) setOpen(null) }} style={{ position: 'fixed', inset: 0, zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12, background: 'rgba(0,0,0,.6)' }}>
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(560px, 100%)', maxHeight: '90dvh', overflow: 'auto', padding: 20, borderRadius: 18, background: 'var(--bg-surface)', color: 'var(--text-primary)', display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><h2 style={{ flex: 1, fontSize: 20, fontWeight: 600, margin: 0 }}>{open === 'import' ? 'Import customers' : 'Merge two customers'}</h2><button type="button" style={big} disabled={busy} onClick={() => setOpen(null)}>Close</button></div>
        {said && <p role={said.bad ? 'alert' : 'status'} style={{ margin: 0, fontSize: 15, color: said.bad ? 'var(--destructive)' : 'var(--success)' }}>{said.text}</p>}
        {open === 'import' && <>
          <CatchInput label="Customer CSV" ref={file} accept=".csv,text/csv" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) read(f); e.target.value = '' }} />
          {!rows.length ? <><p style={{ margin: 0, fontSize: 15 }}>Choose a CSV from your old system. Anyone already here with the same phone or email is left alone.</p><button type="button" style={go} onClick={() => file.current?.click()}>Choose a file</button></> : <>
            <p style={{ margin: 0, fontSize: 15 }}>Check what each column is.</p>
            {Object.keys(map).map(h => <label key={h} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 12, alignItems: 'center', fontSize: 15 }}><span style={{ overflowWrap: 'anywhere' }}>{h}<span style={{ ...small, display: 'block' }}>{rows.find(r => r[h]?.trim())?.[h]?.slice(0, 40) || 'empty'}</span></span>
              <select value={map[h]} onChange={e => setMap(m => ({ ...m, [h]: e.target.value as Column }))} style={field}>{COLUMN_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>)}
            <p style={small}>Nobody is signed up for marketing by an import. They have to agree first.</p>
            <button type="button" style={{ ...go, opacity: ready.length && bid && !busy ? 1 : 0.5 }} disabled={!ready.length || !bid || busy} onClick={() => void doImport()}>{busy ? 'Importing…' : ready.length ? `Import ${ready.length} customer${ready.length === 1 ? '' : 's'}` : 'Say which column is the name, phone or email'}</button>
          </>}
        </>}
        {open === 'merge' && <>
          {twins.length > 0 && !keep && !fold && <div><p style={{ margin: '0 0 8px', fontSize: 15 }}>These look like the same person:</p>{twins.map(([x, y]) => { const [m, n] = x.visits >= y.visits ? [x, y] : [y, x]; return <button key={x.id + y.id} type="button" onClick={() => { setKeep(m.id); setFold(n.id); setSaid(null) }} style={{ ...big, display: 'block', width: '100%', marginBottom: 8, padding: '10px 14px', textAlign: 'left', fontWeight: 500 }}>{who(m)}<span style={{ ...small, display: 'block' }}>and {who(n)}</span></button> })}</div>}
          <label style={{ fontSize: 15 }}>Keep<select value={keep} onChange={e => setKeep(e.target.value)} style={{ ...field, marginTop: 6 }}><option value="">Choose a customer</option>{all.filter(c => c.id !== fold).map(c => <option key={c.id} value={c.id}>{who(c)}</option>)}</select></label>
          <label style={{ fontSize: 15 }}>Fold this one into it<select value={fold} onChange={e => setFold(e.target.value)} style={{ ...field, marginTop: 6 }}><option value="">Choose a customer</option>{all.filter(c => c.id !== keep).map(c => <option key={c.id} value={c.id}>{who(c)}</option>)}</select></label>
          {a && b && <p style={{ margin: 0, fontSize: 15 }}>{b.name}’s sales, notes and tags move to {a.name}. Missing details are filled in. Points and spend are not added together: the higher one is kept. This cannot be undone.</p>}
          <button type="button" style={{ ...go, opacity: a && b && bid && !busy ? 1 : 0.5 }} disabled={!a || !b || !bid || busy} onClick={() => void doMerge()}>{busy ? 'Merging…' : 'Merge them'}</button>
        </>}
      </div>
    </div>}
  </>
}
