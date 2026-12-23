'use client'
import { useEffect, useState } from 'react'

/** POS-1 — every POS feature with a switch. The business type only decides how each one starts. */
interface Feature { key: string; label: string; about: string; on: boolean; by_default: boolean; own_choice: boolean }
interface Answer { type_label: string; type_missing: boolean; features: Feature[] }

export default function FeatureSwitches({ onChanged }: { onChanged?: () => void }) {
  const [data, setData] = useState<Answer | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    setFailed(false)
    try { const r = await fetch('/api/pos/features'); if (!r.ok) throw new Error(); setData(await r.json()) } catch { setFailed(true) }
  }
  useEffect(() => { void load() }, [])

  async function flip(f: Feature) {
    setBusy(f.key); setError(null)
    try {
      const r = await fetch('/api/pos/features', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ feature: f.key, on: !f.on }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) setError(d.error ?? 'That was not saved. Try again.'); else { setData(d); onChanged?.() }
    } catch { setError('No connection, so that was not saved.') }
    setBusy(null)
  }

  if (failed) return <p style={{ fontSize: 14, color: '#EF4444' }}>The list of features could not be loaded. <button onClick={() => void load()} style={{ minHeight: 44, padding: '0 14px', borderRadius: 8, border: '1px solid currentColor', background: 'none', color: 'inherit', cursor: 'pointer', fontFamily: 'inherit' }}>Try again</button></p>
  if (!data) return <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Loading features…</p>
  return (
    <section aria-label="What is switched on" style={{ marginBottom: 24 }}>
      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 4px' }}>What is switched on</h2>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 14px', lineHeight: 1.5 }}>
        {data.type_missing ? 'No business type is set yet, so this starts as general retail.' : `These start the way most ${data.type_label} businesses use them.`} Switch anything on or off. Your choice stays when the type changes.
      </p>
      {error && <p role="alert" style={{ fontSize: 13, color: '#EF4444', margin: '0 0 10px' }}>{error}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8 }}>
        {data.features.map(f => (
          <button key={f.key} type="button" role="switch" aria-checked={f.on} disabled={busy === f.key} onClick={() => void flip(f)}
            style={{ minHeight: 64, textAlign: 'left', display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit', color: 'var(--text-primary)', background: f.on ? 'rgba(127,184,151,0.12)' : 'var(--bg-surface)', border: `1px solid ${f.on ? '#7FB897' : 'rgba(128,128,128,0.25)'}`, opacity: busy === f.key ? 0.6 : 1 }}>
            <span aria-hidden style={{ flexShrink: 0, width: 40, height: 24, borderRadius: 999, background: f.on ? '#2D5240' : 'rgba(128,128,128,0.35)', position: 'relative' }}>
              <span style={{ position: 'absolute', top: 3, left: f.on ? 19 : 3, width: 18, height: 18, borderRadius: '50%', background: '#fff', transition: 'left 120ms' }} />
            </span>
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{f.label} <span style={{ fontWeight: 400, fontSize: 12, color: 'var(--text-secondary)' }}>{f.on ? 'On' : 'Off'}{f.own_choice ? ', your choice' : ''}</span></span>
              <span style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>{f.about}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}
