'use client'
/** M277 — the shop's own licences, registration, insurance and lease, each with its end date, on the compliance page. */
import { useRef, useState, type CSSProperties } from 'react'
import CatchInput from '@/components/catch/CatchInput'
import { saveFetch } from '@/lib/api/save-fetch'
import { businessToday } from '@/lib/date-au'
import { kindOf, PAPERS, PAPER_KEYS, paperState, type PaperKind, type PaperRow } from '@/lib/licence/papers'

const C = { card: 'var(--bg-surface)', text: 'var(--text-primary)', muted: 'var(--text-secondary)', line: 'var(--divider, rgba(127,140,132,.28))' }
const btn = (main = false): CSSProperties => ({ minHeight: 44, padding: '0 16px', borderRadius: 10, border: '1px solid ' + (main ? '#2D5240' : C.line), background: main ? '#2D5240' : 'transparent', color: main ? '#fff' : C.text, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' })
const field: CSSProperties = { width: '100%', minHeight: 46, boxSizing: 'border-box', marginTop: 5, padding: '8px 12px', borderRadius: 10, border: '1px solid ' + C.line, background: 'var(--bg-elevated, transparent)', color: C.text, fontSize: 16, fontFamily: 'inherit' }
type Row = PaperRow & { document_url?: string | null; evidence_note?: string | null; reminder_enabled?: boolean }

export function Licences({ businessId, timezone, rows, onChanged }: { businessId: string; timezone?: string | null; rows: Row[]; onChanged: () => Promise<void> | void }) {
  const today = businessToday(timezone)
  const [open, setOpen] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const [f, setF] = useState<{ kind: PaperKind; title: string; date: string; note: string }>({ kind: 'liquor', title: '', date: '', note: '' })
  const file = useRef<HTMLInputElement>(null)
  const shown = rows.flatMap(r => { const s = paperState(r, today); return s ? [{ r, s }] : [] })
    .sort((a, b) => (a.s.days ?? 1e6) - (b.s.days ?? 1e6))
  const have = new Set(rows.filter(r => r.status !== 'na').map(r => kindOf(r.category)))
  const start = (r?: Row) => {
    const k = (r && kindOf(r.category)) || PAPER_KEYS.find(x => !have.has(x)) || 'other'
    setF({ kind: k, title: r?.title && r.title !== PAPERS[k].label ? r.title : '', date: r?.expiry_date?.slice(0, 10) ?? '', note: r?.evidence_note ?? '' })
    setOpen(r?.id ?? 'new')
  }
  const send = async (method: 'POST' | 'PATCH', body: Record<string, unknown>) => {
    setBusy(true)
    const r = await saveFetch('/api/compliance', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    setBusy(false)
    if (r.ok) { setOpen(null); await onChanged() }
  }
  const save = () => open === 'new'
    ? send('POST', { business_id: businessId, kind: f.kind, title: f.title || null, expiry_date: f.date || null, evidence_note: f.note || null })
    : send('PATCH', { id: open, title: f.title.trim() || PAPERS[f.kind].label, expiry_date: f.date || null, evidence_note: f.note || null })
  const upload = async (id: string, x: File) => {
    const form = new FormData(); form.append('file', x); form.append('itemId', id)
    setBusy(true); const r = await saveFetch('/api/compliance/upload', { method: 'POST', body: form }); setBusy(false)
    if (r.ok) await onChanged()
  }
  const colour = (s: string) => (s === 'ended' ? '#EF4444' : s === 'soon' ? '#D97706' : C.muted)
  const form = (r?: Row) => (
    <div style={{ display: 'grid', gap: 12, padding: '14px 0 4px' }}>
      {!r && <label style={{ fontSize: 14, color: C.muted }}>What is it?
        <select value={f.kind} onChange={e => setF({ ...f, kind: e.target.value as PaperKind })} style={field}>{PAPER_KEYS.map(k => <option key={k} value={k}>{PAPERS[k].label}</option>)}</select>
      </label>}
      <label style={{ fontSize: 14, color: C.muted }}>{f.kind === 'other' ? 'Name' : 'Name (optional)'}<input value={f.title} maxLength={120} placeholder={f.kind === 'other' ? 'Footpath permit' : PAPERS[f.kind].label} onChange={e => setF({ ...f, title: e.target.value })} style={field} /></label>
      <label style={{ fontSize: 14, color: C.muted }}>Last day it covers<input type="date" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} style={field} /></label>
      <label style={{ fontSize: 14, color: C.muted }}>Number or note (optional)<input value={f.note} maxLength={400} onChange={e => setF({ ...f, note: e.target.value })} style={field} /></label>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" disabled={busy || (f.kind === 'other' && !f.title.trim())} onClick={() => void save()} style={btn(true)}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={() => setOpen(null)} style={btn()}>Cancel</button>
        {r && <>
          <CatchInput ref={file} label={PAPERS[f.kind].label + ' copy'} busy={busy} style={{ display: 'none' }} accept="image/*,.pdf" onChange={e => { const x = e.target.files?.[0]; if (x) void upload(r.id, x); e.target.value = '' }} />
          <button type="button" disabled={busy} onClick={() => file.current?.click()} style={btn()}>{r.document_url ? 'Replace the copy' : 'Add a copy'}</button>
          {r.document_url && <a href={r.document_url} target="_blank" rel="noopener noreferrer" style={{ ...btn(), display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Open the copy</a>}
          <button type="button" disabled={busy} onClick={() => { if (confirm('Take this off the list? Aria stops watching its date.')) void send('PATCH', { id: r.id, status: 'na' }) }} style={btn()}>Take off the list</button>
        </>}
      </div>
    </div>
  )
  return (
    <section aria-label="Licences and insurance" style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 16, padding: '18px 20px', marginBottom: 24, color: C.text }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Licences and insurance</h2>
        {open !== 'new' && <button type="button" onClick={() => start()} style={btn(!shown.length)}>Add one</button>}
      </div>
      {!shown.length && open !== 'new' && <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.5, color: C.muted }}>Add your liquor licence, food registration, insurance and lease with their end dates. Aria tells you two months before one that can close the shop.</p>}
      {open === 'new' && form()}
      {shown.length > 0 && (
        <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>
          {shown.map(({ r, s }) => (
            <li key={r.id} style={{ borderTop: '1px solid ' + C.line, padding: '12px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{s.name}</p>
                  <p style={{ margin: '2px 0 0', fontSize: 14, lineHeight: 1.45, color: colour(s.state), fontWeight: s.state === 'ended' || s.state === 'soon' ? 600 : 400 }}>{s.words}{s.stops && (s.state === 'ended' || s.state === 'soon') ? `. ${s.stops}` : ''}</p>
                </div>
                {open !== r.id && <button type="button" onClick={() => start(r)} style={btn()}>{s.state === 'none' ? 'Add the date' : s.state === 'ok' ? 'Change' : 'I renewed it'}</button>}
              </div>
              {open === r.id && form(r)}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
