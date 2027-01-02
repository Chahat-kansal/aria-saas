'use client'
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'

/** MS-NOTICE (M91-2) — the support page listed questions and had no way to ask one. It is saved as a support ticket; nothing else is sent. */
export default function WriteToSupport({ onSent }: { onSent: () => void }) {
  const [open, setOpen] = useState(false), [about, setAbout] = useState(''), [text, setText] = useState(''), [busy, setBusy] = useState(false), [said, setSaid] = useState('')
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setSaid('')
    const r = await saveFetch('/api/aria/ask/escalate', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subject: about.trim(), message: text.trim(), category: 'general', from_support_page: true }) })
    setBusy(false)
    if (!r.ok) { setSaid('That was not sent. Your words are still here. Try again.'); return }
    setAbout(''); setText(''); setOpen(false); setSaid('Sent. It is in the list below.'); onSent()
  }
  const field = { width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.25)', background: 'transparent', color: 'inherit', fontSize: 16, fontFamily: 'inherit' } as const
  const btn = { minHeight: 44, padding: '0 18px', borderRadius: 10, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' } as const
  return (
    <div style={{ marginTop: 12 }}>
      {!open ? <button type="button" onClick={() => { setOpen(true); setSaid('') }} style={{ ...btn, border: 'none', background: '#2D5240', color: '#fff' }}>Write to support</button>
        : <form onSubmit={e => void send(e)} style={{ display: 'grid', gap: 10 }}>
          <label style={{ fontSize: 13 }}>What is it about?<input required maxLength={200} value={about} onChange={e => setAbout(e.target.value)} style={{ ...field, marginTop: 4 }} /></label>
          <label style={{ fontSize: 13 }}>What happened, and what did you expect?<textarea required minLength={10} maxLength={4000} rows={5} value={text} onChange={e => setText(e.target.value)} style={{ ...field, marginTop: 4, resize: 'vertical' }} /></label>
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, opacity: .75 }}>Do not put passwords or card numbers in here.</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" disabled={busy || !about.trim() || text.trim().length < 10} style={{ ...btn, border: 'none', background: '#2D5240', color: '#fff', opacity: busy || !about.trim() || text.trim().length < 10 ? .5 : 1 }}>{busy ? 'Sending…' : 'Send'}</button>
            <button type="button" onClick={() => setOpen(false)} style={{ ...btn, border: '1px solid rgba(255,255,255,0.25)', background: 'transparent', color: 'inherit' }}>Cancel</button>
          </div>
        </form>}
      {said && <p role="status" style={{ margin: '8px 0 0', fontSize: 13, lineHeight: 1.5 }}>{said}</p>}
    </div>
  )
}
