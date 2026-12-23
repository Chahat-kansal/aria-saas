'use client'
import { useEffect, useState } from 'react'
import { TYPE_CHOICES, isTypeMissing, type BusinessType } from '@/lib/industry/business-type'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { useTypeMissing } from '@/lib/pos/feature-choices'

/**
 * POS-1 — a business with no type is asked once what it is. Until it answers it is general retail everywhere.
 * "Not now" is remembered on this device; Setup > Business Type is always there.
 */
const LATER = 'aria_type_ask_later'

function Ask({ onSaved }: { onSaved: (t: BusinessType) => void }) {
  const [hidden, setHidden] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { try { setHidden(localStorage.getItem(LATER) === '1') } catch { setHidden(false) } }, [])
  if (hidden) return null
  async function choose(t: BusinessType) {
    setBusy(true); setError(null)
    try {
      const r = await fetch('/api/settings/business', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ industry: t }) })
      if (!r.ok) { const d = await r.json().catch(() => ({})); setError(d.error ?? 'That was not saved. Try again.') } else onSaved(t)
    } catch { setError('No connection, so that was not saved.') }
    setBusy(false)
  }
  const later = () => { try { localStorage.setItem(LATER, '1') } catch { /* asked again next time */ } setHidden(true) }
  return (
    <div role="region" aria-label="What kind of business is this?" data-added="pos-1-type"
      style={{ padding: '12px 14px', background: '#22382D', color: '#fff', borderBottom: '1px solid #7FB897', fontFamily: "'Inter', sans-serif" }}>
      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>What kind of business is this?</div>
      <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.8)', marginBottom: 10 }}>It sets how the till and menus start. Nothing is locked: you can switch any feature on later.</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {TYPE_CHOICES.map(t => (
          <button key={t.key} type="button" disabled={busy} onClick={() => void choose(t.key)}
            style={{ minHeight: 44, padding: '0 14px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.35)', background: 'rgba(255,255,255,0.08)', color: '#fff', fontSize: 14, cursor: 'pointer', fontFamily: 'inherit', opacity: busy ? 0.6 : 1 }}>{t.pick}</button>
        ))}
        <button type="button" onClick={later} style={{ minHeight: 44, padding: '0 14px', borderRadius: 10, border: 'none', background: 'none', color: 'rgba(255,255,255,0.8)', fontSize: 14, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline' }}>Not now</button>
      </div>
      {error && <div role="alert" style={{ fontSize: 13, color: '#FCA5A5', marginTop: 8 }}>{error}</div>}
    </div>
  )
}

/** On the till: it learns the type is missing from the same answer as its items, and reloads them once answered. */
export function TillTypeAsk() {
  const missing = useTypeMissing()
  if (!missing) return null
  return <Ask onSaved={() => window.dispatchEvent(new Event('aria-till-refresh'))} />
}

/** On every other POS page. */
export function ShellTypeAsk() {
  const { business, refreshBusiness } = useBusinessContext()
  if (!business || !isTypeMissing(business.industry)) return null
  return <Ask onSaved={() => { void refreshBusiness() }} />
}
