'use client'
import { useEffect, useRef, useState } from 'react'
import { UNDO_EVENT } from '@/lib/api/save-fetch'
import { dataChanged } from '@/lib/query/changed'

interface Offer { id: string; what: string; for?: string }
/**
 * M90 — after a save that can be undone: what changed, and Undo. It stays twenty seconds; the change itself can be undone for an hour from
 * the list of changes in Ask Aria (AuditLogCard). One at a time: the newest save is the one a person means.
 */
export default function UndoBar() {
  const [offer, setOffer] = useState<Offer | null>(null), [said, setSaid] = useState(''), [busy, setBusy] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const until = (ms: number) => { clearTimeout(timer.current); timer.current = setTimeout(() => { setOffer(null); setSaid('') }, ms) }
  useEffect(() => {
    const on = (e: Event) => { setOffer((e as CustomEvent<Offer>).detail); setSaid(''); until(20_000) }
    window.addEventListener(UNDO_EVENT, on)
    return () => { window.removeEventListener(UNDO_EVENT, on); clearTimeout(timer.current) }
  }, [])
  const undo = async () => {
    if (!offer || busy) return
    clearTimeout(timer.current); setBusy(true)
    const r = await fetch(offer.for === 'roster' ? '/api/staff/roster/undo' : '/api/aria/ask/rollback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ log_id: offer.id }) }).catch(() => null)
    const d = await r?.json().catch(() => null) as { ok?: boolean; error?: string } | null
    setBusy(false); setOffer(null)
    setSaid(d?.ok ? 'Undone. It is back as it was.' : d?.error ?? 'Not undone: the connection dropped. Try again from Ask Aria.')
    if (d?.ok) await dataChanged()
    until(d?.ok ? 5000 : 12_000)
  }
  if (!offer && !said) return null
  const btn = { minHeight: 44, minWidth: 44, border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'inherit' } as const
  return (
    <div role="status" data-testid="undo-bar" style={{ position: 'fixed', left: 12, right: 12, bottom: 'calc(84px + env(safe-area-inset-bottom))', zIndex: 9999, maxWidth: 460, margin: '0 auto', display: 'flex', alignItems: 'center', gap: 4, padding: '4px 4px 4px 14px', borderRadius: 12, background: '#1B2A22', color: '#F5F3EC', border: '1px solid rgba(127,184,151,0.35)', boxShadow: '0 6px 24px rgba(0,0,0,0.35)', fontSize: 14, lineHeight: 1.4 }}>
      <span style={{ flex: 1, minWidth: 0, padding: '8px 0', overflowWrap: 'anywhere' }}>{said || offer?.what || 'Saved'}</span>
      {offer && <button type="button" onClick={() => void undo()} disabled={busy} style={{ ...btn, padding: '0 12px', color: '#9AD0B2', fontSize: 14, fontWeight: 700 }}>{busy ? 'Undoing…' : 'Undo'}</button>}
      <button type="button" aria-label="Close" onClick={() => { clearTimeout(timer.current); setOffer(null); setSaid('') }} style={{ ...btn, color: 'rgba(245,243,236,0.7)', fontSize: 16 }}>✕</button>
    </div>
  )
}
