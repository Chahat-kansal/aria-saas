'use client'
/** M204 / M180d — the owner's switch for posts Aria drafts from what the till shows. */
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'

const btn: React.CSSProperties = { minHeight: 44, padding: '0 18px', borderRadius: 10, border: '1px solid var(--divider)', background: 'transparent', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }
export function TillDrafts() {
  const r = useRead<{ on: boolean }>('/api/social/till-drafts', { what: 'this setting' }), [set, setSet] = useState<boolean | null>(null), [busy, setBusy] = useState(false)
  // Only the owner decides this. A linked manager sees the drafts, not the switch.
  if (!r.data && !r.error) return null
  const on = set ?? r.data?.on
  const turn = async () => { setBusy(true); const a = await saveFetch('/api/social/till-drafts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: !on }) }); setBusy(false); if (a.ok) setSet(!on) }
  return (
    <section data-till-drafts style={{ background: 'var(--bg-surface, rgba(255,255,255,0.04))', border: '1px solid var(--divider)', borderRadius: 16, padding: 20, marginBottom: 28 }}>
      <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>Drafts from your till</h2>
      <p style={{ fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.5, margin: '4px 0 14px' }}>When something sells far more than usual, a member reaches a new level, there is a lot of one item in stock, or your quietest day is tomorrow, Aria puts one draft below with the reason. One a day at most. It is never posted unless you approve it, and it is never about alcohol or anything else for over 18s.</p>
      {r.error ? <p style={{ fontSize: 14, color: 'var(--text-primary)', margin: 0 }}>{r.error}</p> : <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <span role="status" style={{ fontSize: 14, color: 'var(--text-primary)' }}>{on ? 'On' : 'Off'}</span>
        <button type="button" aria-pressed={!!on} disabled={busy} style={btn} onClick={() => void turn()}>{on ? 'Turn off' : 'Turn on'}</button>
      </div>}
    </section>
  )
}
