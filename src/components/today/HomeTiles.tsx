'use client'
/** M56 — numbers the owner keeps on Home, and the offer of one they keep asking for. Nothing is added unless they say so. */
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import type { HomeTiles as Data } from '@/lib/home-tiles/load'

const dim = 'var(--text-secondary, rgba(255,255,255,0.6))', line = '1px solid rgba(255,255,255,0.07)', green = '#7FB897'
const quiet = { minHeight: 44, background: 'none', border: 'none', padding: 0, color: green, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' } as const

export function HomeTiles({ businessId }: { businessId: string }) {
  const [picking, setPicking] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null)
  const at = '/api/aria/home-tiles?business_id=' + encodeURIComponent(businessId), r = useRead<Data & { can_edit: boolean }>(at + (picking ? '&catalogue=1' : ''), { what: 'your pinned numbers', quiet: true }), d = r.data
  async function change(c: { pin?: string; unpin?: string; no?: string }) {
    setBusy(true); setError(null)
    try {
      const x = await saveFetch('/api/aria/home-tiles', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, ...c }) })
      if (!x.ok) throw new Error(((await x.json().catch(() => null)) as { error?: string } | null)?.error ?? 'That was not saved. Try again.')
      setPicking(false); await r.reload()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  if (!d && !picking) return null
  const tiles = d?.tiles ?? [], left = (d?.catalogue ?? []).filter(k => !tiles.some(t => t.key === k.key))
  return (
    <section aria-label="Your numbers" style={{ color: 'var(--text-primary, #E8EDE7)' }}>
      {d?.offer && <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 18px', padding: '4px 14px', marginBottom: 10, border: line, borderRadius: 12, background: '#13131a', fontSize: 13 }}>
        <span style={{ flex: '1 1 220px', padding: '8px 0' }}>You have asked for {d.offer.label} {d.offer.times} times this month. Keep it on this page?</span>
        <button type="button" disabled={busy} style={quiet} onClick={() => void change({ pin: d.offer!.key })}>Keep it here</button>
        <button type="button" disabled={busy} style={{ ...quiet, color: dim }} onClick={() => void change({ no: d.offer!.key })}>No thanks</button>
      </div>}
      {tiles.length > 0 && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
        {tiles.map(t => <div key={t.key} style={{ background: '#13131a', border: line, borderRadius: 12, padding: '12px 14px 2px', minWidth: 0 }}>
          <div style={{ fontSize: 12, color: dim }}>{t.label}</div>
          <div style={{ fontSize: t.unknown ? 16 : 22, fontWeight: 700, margin: '4px 0', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{t.unknown ? 'Not known' : t.display}</div>
          {d?.can_edit && <button type="button" disabled={busy} aria-label={`Take ${t.label} off this page`} style={{ ...quiet, color: dim, fontWeight: 400, fontSize: 12 }} onClick={() => void change({ unpin: t.key })}>Take off</button>}
        </div>)}
      </div>}
      {(d?.can_edit || picking) && !d?.full && (picking
        ? <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 14px' }}>
            <select aria-label="Number to keep on this page" disabled={busy || !d?.catalogue} defaultValue="" onChange={e => { if (e.target.value) void change({ pin: e.target.value }) }} style={{ minHeight: 44, maxWidth: '100%', borderRadius: 8, border: '1px solid rgba(127,127,127,0.35)', background: '#13131a', color: 'inherit', padding: '0 10px', fontSize: 14, fontFamily: 'inherit' }}>
              <option value="">{d?.catalogue ? 'Pick a number' : 'Reading your numbers…'}</option>{left.map(k => <option key={k.key} value={k.key}>{k.label}</option>)}
            </select><button type="button" style={{ ...quiet, color: dim }} onClick={() => setPicking(false)}>Cancel</button></div>
        : <button type="button" style={quiet} onClick={() => setPicking(true)}>Keep a number on this page</button>)}
      {error && <p role="alert" style={{ fontSize: 13, color: '#F87171', margin: '4px 0 0' }}>{error}</p>}
    </section>
  )
}

/** On a live numbers page: keep this one on Home too. */
export function PinToHome({ businessId, figure }: { businessId: string; figure: string }) {
  const [said, setSaid] = useState<string | null>(null), [busy, setBusy] = useState(false)
  async function pin() {
    setBusy(true)
    try { const x = await saveFetch('/api/aria/home-tiles', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, pin: figure }) }), j = await x.json().catch(() => null) as { error?: string; reason?: string } | null; setSaid(x.ok ? 'On your Home page' : j?.reason ?? j?.error ?? 'That was not saved. Try again.') }
    catch { setSaid('That was not saved. Try again.') } finally { setBusy(false) }
  }
  return said ? <div role="status" style={{ fontSize: 12, padding: '10px 0' }}>{said}</div> : <button type="button" disabled={busy} onClick={() => void pin()} style={{ minHeight: 44, background: 'none', border: 'none', padding: 0, color: '#2D5240', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Keep on Home</button>
}
