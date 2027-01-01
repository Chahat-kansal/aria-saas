'use client'
/** MS-MONEY (V6) — the bills that came by email, on the Receipt Scan page. Opening one shows the same review a photographed bill gets. */
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'

interface Row { id: string; state: 'reading' | 'unread' | 'waiting'; at: string; from: string; subject: string; file: string; supplier: string | null; number: string | null; total: number | null; flags: string[]; why_unread: string | null }
const link = { minHeight: 44, background: 'none', border: 'none', padding: 0, color: '#7FB897', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' } as const

export function EmailBills<T>({ businessId, onOpen }: { businessId: string; onOpen: (r: T) => void }) {
  const read = useRead<{ bills: Row[] }>('/api/inventory/email-bills?business_id=' + encodeURIComponent(businessId), { what: 'bills that came by email', quiet: true })
  const [busy, setBusy] = useState(''), [error, setError] = useState<{ id: string; text: string } | null>(null), bills = read.data?.bills ?? []
  async function act(id: string, action: 'open' | 'file' | 'set_aside') {
    setBusy(id + action); setError(null)
    // Opened at once, so the browser does not stop it as a pop-up.
    const tab = action === 'file' ? window.open('', '_blank') : null
    try {
      const r = await saveFetch('/api/inventory/email-bills', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, id, action }) }), d = await r.json().catch(() => ({})) as { error?: string; url?: string }
      if (!r.ok) { tab?.close(); setError({ id, text: d.error ?? 'That did not work. Try again.' }); void read.reload() }
      else if (action === 'file' && d.url) { if (tab) tab.location.href = d.url; else window.location.href = d.url }
      else if (action === 'open') onOpen(d as T)
      else await read.reload()
    } finally { setBusy('') }
  }
  if (!bills.length) return null
  return (
    <section aria-label="Bills that came by email" className="mb-6 rounded-2xl p-4" style={{ background: '#13131a', border: '1px solid rgba(255,255,255,0.07)' }}>
      <h2 className="text-white font-semibold" style={{ margin: 0, fontSize: 16 }}>Came by email ({bills.length})</h2>
      <p style={{ margin: '4px 0 0', fontSize: 13, color: '#9ca3af' }}>Nothing is paid or added to stock until you check it.</p>
      {bills.map(b => (
        <div key={b.id} style={{ borderTop: '1px solid rgba(255,255,255,0.07)', marginTop: 12, paddingTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, color: '#fff', fontSize: 15, fontWeight: 600 }}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{b.supplier ?? b.file}{b.number ? `, ${b.number}` : ''}</span><span style={{ whiteSpace: 'nowrap' }}>{b.total === null ? '' : '$' + b.total.toFixed(2)}</span></div>
          <div style={{ fontSize: 13, color: '#9ca3af', overflowWrap: 'anywhere', marginTop: 2 }}>From {b.from}, {new Date(b.at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}</div>
          {b.flags.map(f => <p key={f} style={{ margin: '8px 0 0', fontSize: 13, lineHeight: 1.5, color: '#F87171' }}>{f}</p>)}
          {b.state === 'reading' && <p style={{ margin: '8px 0 0', fontSize: 13, color: '#9ca3af' }}>Aria is reading it.</p>}
          {b.why_unread && <p style={{ margin: '8px 0 0', fontSize: 13, color: '#9ca3af' }}>{b.why_unread}</p>}
          {error?.id === b.id && <p role="alert" style={{ margin: '8px 0 0', fontSize: 13, color: '#F87171' }}>{error.text}</p>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 20px' }}>
            {b.state !== 'reading' && <button type="button" style={link} disabled={!!busy} onClick={() => void act(b.id, 'open')}>{busy === b.id + 'open' ? 'Opening…' : b.state === 'unread' ? 'Read it now' : 'Check this bill'}</button>}
            <button type="button" style={link} disabled={!!busy} onClick={() => void act(b.id, 'file')}>See the file</button>
            <button type="button" style={link} disabled={!!busy} onClick={() => void act(b.id, 'set_aside')}>Take off the list</button>
            {b.flags.length > 0 && <a href="/dashboard/scam-check" style={{ ...link, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Scam check</a>}
          </div>
        </div>
      ))}
    </section>
  )
}
