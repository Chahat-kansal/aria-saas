'use client'
/** TEAM-1 — one person's certificates, for the owner: add one, open it, mark it checked. Expiry then shows on the Staff page and in their app. */
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { DOC_TYPES } from '@/lib/staff/doc-types'
import { formatAuDate } from '@/lib/date-au'

interface Doc { id: string; document_name: string; document_type: string; expiry_date: string | null; file_url: string | null; is_verified: boolean }
const field: React.CSSProperties = { width: '100%', minHeight: 46, borderRadius: 10, border: '1px solid var(--team-line, rgba(232,237,231,.2))', background: 'var(--bg-elevated, #1A2620)', color: 'var(--text-primary, #E8EDE7)', padding: '8px 12px', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box', marginTop: 5 }
const btn: React.CSSProperties = { minHeight: 44, padding: '0 14px', borderRadius: 10, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', background: 'transparent', color: 'var(--text-primary, #E8EDE7)', border: '1px solid var(--team-line, rgba(232,237,231,.24))', display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }
const muted = 'var(--text-secondary, #A8B5A8)'

export function StaffPapers({ staffId, docs, onChanged }: { staffId: string; docs: Doc[]; onChanged: () => void }) {
  const [f, setF] = useState({ document_type: 'rsa', document_name: '', expiry_date: '' }), [busy, setBusy] = useState('')
  const today = new Date().toLocaleDateString('en-CA')
  const save = async (key: string, method: 'POST' | 'PATCH', body: unknown) => {
    setBusy(key)
    const r = await saveFetch('/api/staff/documents', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    setBusy('')
    if (r.ok) { setF(v => ({ ...v, document_name: '', expiry_date: '' })); onChanged() }
  }
  return (
    <div>
      {!docs.length && <p style={{ fontSize: 14.5, color: muted }}>No certificates yet. They can add their own from the staff app, with a photo.</p>}
      {docs.map(d => {
        const gone = !!d.expiry_date && d.expiry_date < today
        return (
          <div key={d.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid var(--divider, rgba(232,237,231,.1))' }}>
            <div style={{ flex: '1 1 200px' }}><b style={{ fontSize: 15 }}>{d.document_name}</b><span style={{ display: 'block', fontSize: 13.5, color: gone ? 'var(--team-bad, #F6A5A0)' : muted }}>{d.expiry_date ? `${gone ? 'Expired' : 'Expires'} ${formatAuDate(d.expiry_date)}` : 'No expiry date'}{d.is_verified ? ', checked' : ', not checked yet'}</span></div>
            <div style={{ display: 'flex', gap: 8 }}>{d.file_url && <a href={d.file_url} target="_blank" rel="noopener noreferrer" style={btn}>Open</a>}{!d.is_verified && <button type="button" disabled={!!busy} style={btn} onClick={() => void save(d.id, 'PATCH', { id: d.id })}>{busy === d.id ? 'Saving…' : 'I’ve checked it'}</button>}</div>
          </div>
        )
      })}
      <h3 style={{ fontSize: 15, fontWeight: 600, margin: '20px 0 10px' }}>Add one you have seen</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, alignItems: 'end' }}>
        <label style={{ fontSize: 14, color: muted }}>What<select value={f.document_type} onChange={e => setF(v => ({ ...v, document_type: e.target.value }))} style={field}>{Object.entries(DOC_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label style={{ fontSize: 14, color: muted }}>Number or name (optional)<input value={f.document_name} onChange={e => setF(v => ({ ...v, document_name: e.target.value }))} maxLength={120} style={field} /></label>
        <label style={{ fontSize: 14, color: muted }}>Expires<input type="date" value={f.expiry_date} onChange={e => setF(v => ({ ...v, expiry_date: e.target.value }))} style={field} /></label>
        <button type="button" disabled={!!busy} style={{ ...btn, minHeight: 46, justifyContent: 'center', background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #fff)', border: 'none' }} onClick={() => void save('new', 'POST', { staff_id: staffId, document_type: f.document_type, document_name: f.document_name.trim() || DOC_TYPES[f.document_type as keyof typeof DOC_TYPES], expiry_date: f.expiry_date || null })}>{busy === 'new' ? 'Saving…' : 'Add'}</button>
      </div>
    </div>
  )
}
