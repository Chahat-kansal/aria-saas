'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useOwnerBusiness } from '../OwnerBusinessContext'
import { INK, SUBTEXT, BORDER, FONT_MONO, ACCENT } from '@/app/owner/theme'

// PARITY-14+15 P1 (N3) — the "Today so far" tile. The owner pins it (home-screen shortcut, long-press
// the Aria icon → "Today so far"). One small read; works offline from the last copy, labelled "as of".
// GROUNDING-TEETH: no history → "not enough history yet", never an invented baseline.

interface Tile {
  as_of: string; takings: number; sales_count: number; typical_by_now: number | null
  vs_typical_pct: number | null; weekday: string; waiting_decisions: number; alerts: number
  _cached_at?: string
}

const money = (n: number) => '$' + (Number(n) || 0).toFixed(2)

export default function OwnerTilePage() {
  const business = useOwnerBusiness()
  const [tile, setTile] = useState<Tile | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/owner/tile?business_id=' + business.id)
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setError(j?.offline ? 'You’re offline and this phone has no earlier copy yet.' : 'Today’s figures couldn’t be read just now.'); return }
      setTile(j as Tile); setError(null)
    } catch { setError('Today’s figures couldn’t be read just now.') }
  }, [business.id])

  useEffect(() => {
    load()
    const t = setInterval(load, 60_000)
    const vis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis) }
  }, [load])

  if (error && !tile) return <div style={{ padding: 20, color: SUBTEXT, fontSize: 14 }} role="alert">{error} <button onClick={load} style={{ minHeight: 44, marginLeft: 8 }}>Retry</button></div>
  if (!tile) return <div style={{ padding: 20, color: SUBTEXT, fontSize: 14 }}>Loading…</div>

  const asOf = new Date(tile._cached_at ?? tile.as_of)
  const pct = tile.vs_typical_pct
  return (
    <div style={{ padding: 16 }}>
      <div style={{ background: INK, borderRadius: 20, padding: 20, color: '#fff' }}>
        <div style={{ fontFamily: FONT_MONO, fontSize: 10, color: ACCENT, letterSpacing: '0.06em', textTransform: 'uppercase', display: 'flex', justifyContent: 'space-between' }}>
          <span>Today so far</span>
          <span>{tile._cached_at ? 'offline · ' : ''}as of {asOf.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}</span>
        </div>
        <div style={{ fontSize: 40, fontWeight: 700, marginTop: 10, fontVariantNumeric: 'tabular-nums' }}>{money(tile.takings)}</div>
        <div style={{ fontSize: 14, color: '#cfcfcf', marginTop: 4 }}>
          {tile.sales_count} sale{tile.sales_count === 1 ? '' : 's'} ·{' '}
          {tile.typical_by_now === null
            ? 'not enough history yet for a typical ' + tile.weekday
            : 'a typical ' + tile.weekday + ' by now: ' + money(tile.typical_by_now)}
        </div>
        {pct !== null && (
          <div style={{ marginTop: 10, display: 'inline-block', padding: '4px 10px', borderRadius: 999, background: pct >= 0 ? ACCENT : '#ffd6d6', color: INK, fontWeight: 700, fontSize: 13 }}>
            {(pct >= 0 ? '+' : '') + pct + '% vs typical'}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
        <Link href={'/owner/' + business.slug + '/decisions'} style={{ flex: 1, minHeight: 64, border: '1px solid ' + BORDER, borderRadius: 14, padding: 14, textDecoration: 'none', color: INK, background: '#fff' }}>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{tile.waiting_decisions}</div>
          <div style={{ fontSize: 12, color: SUBTEXT }}>waiting on you</div>
        </Link>
        <Link href={'/owner/' + business.slug} style={{ flex: 1, minHeight: 64, border: '1px solid ' + BORDER, borderRadius: 14, padding: 14, textDecoration: 'none', color: INK, background: '#fff' }}>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{tile.alerts}</div>
          <div style={{ fontSize: 12, color: SUBTEXT }}>money leak{tile.alerts === 1 ? '' : 's'} flagged</div>
        </Link>
      </div>
      <div style={{ fontSize: 12, color: SUBTEXT, marginTop: 12, lineHeight: 1.5 }}>
        Pin this: add Aria to your home screen, then long-press its icon and choose “Today so far”.
      </div>
    </div>
  )
}
