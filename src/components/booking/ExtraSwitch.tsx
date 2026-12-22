'use client'
// STEAL-1 P3 — the owner's switch for the booking extra, with what guests would really be shown.
import { useEffect, useState } from 'react'

type Preview = { party: number; time: string; extra: { name: string; price: number; reason: string } | null }

export function ExtraSwitch() {
  const [on, setOn] = useState<boolean | null>(null)
  const [preview, setPreview] = useState<Preview[]>([])
  const [msg, setMsg] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let live = true
    fetch('/api/loyalty/extras?preview=booking').then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(d => { if (live) { setOn(d.extras.booking_boost.enabled); setPreview(d.booking_preview ?? []) } })
      .catch(() => { if (live) setMsg('Could not load this setting. Please refresh.') })
    return () => { live = false }
  }, [])

  async function flip() {
    setSaving(true); setMsg('')
    const r = await fetch('/api/loyalty/extras', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ booking_boost: !on }) }).catch(() => null)
    setSaving(false)
    if (!r?.ok) { setMsg('That change did not save. Please try again.'); return }
    setOn((await r.json()).extras.booking_boost.enabled)
  }

  const muted = 'rgba(232,237,231,0.6)'
  return (
    <section aria-label="Optional extra when booking" style={{ border: '1px solid rgba(127,184,151,0.2)', borderRadius: 14, padding: 16, marginBottom: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
        <h2 style={{ fontSize: 14, fontWeight: 700, margin: 0 }}>Offer one extra when guests book</h2>
        {on !== null && (
          <button type="button" role="switch" aria-checked={on} disabled={saving} onClick={() => void flip()}
            style={{ minHeight: 44, minWidth: 72, borderRadius: 100, border: '1px solid rgba(127,184,151,0.4)', background: on ? '#2D5240' : 'transparent', color: on ? '#E8EDE7' : '#7FB897', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
            {on ? 'On' : 'Off'}
          </button>
        )}
      </div>
      <p style={{ fontSize: 13, color: muted, lineHeight: 1.5, margin: '6px 0 0' }}>
        Guests see one item they can choose to add, at your menu price. It is never ticked for them and nothing is charged online. If they add it, it shows on the booking. Alcohol and items with a dietary claim in the name are never offered.
      </p>
      {preview.map(p => (
        <p key={p.party + p.time} style={{ fontSize: 13, margin: '8px 0 0', lineHeight: 1.5 }}>
          {p.party} people at {p.time}: {p.extra ? <strong>{p.extra.name}, A${p.extra.price.toFixed(2)}</strong> : 'nothing fits, so nothing is shown'}
          {p.extra && <span style={{ color: muted }}>. {p.extra.reason}</span>}
        </p>
      ))}
      {msg && <p role="alert" style={{ fontSize: 13, color: '#ef4444', margin: '8px 0 0' }}>{msg}</p>}
    </section>
  )
}
