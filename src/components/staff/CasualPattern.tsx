'use client'
import Link from 'next/link'
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import type { Regular } from '@/lib/staff/casual-pattern'

interface Answer { people: Regular[]; says: string; link: string }
const ink = 'var(--text-primary, #E8EDE7)', soft = 'var(--text-secondary, #A8B5A8)', line = '1px solid var(--team-line, rgba(232,237,231,.16))'
const btn: React.CSSProperties = { minHeight: 44, padding: '0 14px', borderRadius: 10, border: line, background: 'transparent', color: ink, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }

/** MB12 — drawn only when there is somebody. Counts from the roster, and where to ask. Aria decides nothing here. */
export default function CasualPattern() {
  const r0 = useRead<Answer>('/api/staff/casual-pattern'), a = r0.data, [busy, setBusy] = useState(false), [note, setNote] = useState('')
  const looked = async (id: string) => {
    setBusy(true); setNote('')
    const r = await saveFetch('/api/staff/casual-pattern', { method: 'POST', inline: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => null)
    if (r?.ok) await r0.reload(); else setNote('That was not saved. Try again.')
    setBusy(false)
  }
  if (!a?.people?.length) return r0.lost ? <p role="status" style={{ margin: '0 0 16px', fontSize: 14, color: soft }}>Casual staff with regular weeks could not be checked just now.</p> : null
  return (
    <section aria-label="Casual staff with regular weeks" style={{ background: 'var(--team-card, rgba(232,237,231,.04))', border: line, borderRadius: 14, padding: '14px 16px', marginBottom: 16, color: ink }}>
      <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>Casual staff with regular weeks</h2>
      <p style={{ margin: '6px 0 0', fontSize: 14.5, lineHeight: 1.5, color: soft }}>{a.says} After 6 months, or 12 in a small business, a casual can ask in writing to change to permanent, and you have 21 days to answer. <a href={a.link} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>Read it on Fair Work</a></p>
      <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>{a.people.map(p => (
        <li key={p.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', padding: '12px 0', borderTop: line }}>
          <div style={{ flex: '1 1 210px', minWidth: 0, fontSize: 14.5, lineHeight: 1.45 }}><b>{p.name}</b><span style={{ display: 'block', color: soft }}>{p.text}</span></div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><Link href={'/dashboard/staff/' + p.id} style={btn}>Open</Link><button type="button" disabled={busy} style={btn} onClick={() => void looked(p.id)}>I have looked at this</button></div>
        </li>
      ))}</ul>
      {note && <p role="alert" style={{ margin: '8px 0 0', fontSize: 14 }}>{note}</p>}
    </section>
  )
}
