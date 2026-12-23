'use client'
import { useCallback, useEffect, useState } from 'react'
import type { TipRow } from '@/lib/pos/tips'

/** POS-2 — tips by the person who served. */
interface Answer { from: string; to: string; today: string; rows: TipRow[]; cash: number; card: number; total: number }
const money = (n: number) => 'A$' + (Number(n) || 0).toFixed(2)
const back = (ymd: string, days: number) => new Date(Date.parse(ymd + 'T12:00:00Z') - days * 86400000).toISOString().slice(0, 10)
const box: React.CSSProperties = { minHeight: 44, padding: '8px 12px', borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', cursor: 'pointer' }
const cell: React.CSSProperties = { padding: '12px 8px', fontSize: 14, textAlign: 'right', borderTop: '1px solid color-mix(in srgb, currentColor 14%, transparent)' }

export default function TipsReport() {
  const [d, setD] = useState<Answer | null>(null), [error, setError] = useState<string | null>(null)
  const load = useCallback((from?: string, to?: string) => {
    setError(null)
    fetch('/api/pos/reports/tips' + (from && to ? `?from=${from}&to=${to}` : ''), { cache: 'no-store' }).then(async r => { const x = await r.json(); if (!r.ok) throw new Error(x.error); setD(x) }).catch(e => setError((e as Error).message || 'The tips could not be read.'))
  }, [])
  useEffect(() => { load() }, [load])
  return (
    <div style={{ padding: '24px 16px', maxWidth: 760, color: 'var(--text-primary)', fontFamily: "'Manrope',sans-serif" }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px' }}>Tips</h1>
      <p style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary)', margin: '0 0 16px' }}>By the person who served. Tips are not part of your sales figures. Card tips arrive with your card payout.</p>
      {d && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
        <button type="button" style={box} onClick={() => load(d.today, d.today)}>Today</button>
        <button type="button" style={box} onClick={() => load(back(d.today, 6), d.today)}>Last 7 days</button>
        <button type="button" style={box} onClick={() => load(back(d.today, 27), d.today)}>Last 28 days</button>
        <label style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>From<input type="date" style={box} value={d.from} max={d.to} onChange={e => e.target.value && load(e.target.value, d.to)} /></label>
        <label style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>To<input type="date" style={box} value={d.to} min={d.from} max={d.today} onChange={e => e.target.value && load(d.from, e.target.value)} /></label>
      </div>}
      {error && <p role="alert" style={{ fontSize: 14, padding: 10, borderRadius: 10, background: '#5B1F1A', color: '#fff' }}>{error}</p>}
      {d && (d.rows.length === 0 ? <p style={{ fontSize: 15 }}>No tips on these days.</p> : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Served by', 'Cash', 'Card', 'Total'].map((h, i) => <th key={h} style={{ padding: '8px', fontSize: 13, textAlign: i ? 'right' : 'left', color: 'var(--text-secondary)' }}>{h}</th>)}</tr></thead>
          <tbody>
            {d.rows.map(r => <tr key={r.name}><td style={{ ...cell, textAlign: 'left', overflowWrap: 'anywhere' }}>{r.name}<br /><span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{r.sales} sale{r.sales === 1 ? '' : 's'}</span></td><td style={cell}>{money(r.cash)}</td><td style={cell}>{money(r.card)}</td><td style={{ ...cell, fontWeight: 700 }}>{money(r.total)}</td></tr>)}
            <tr style={{ fontWeight: 700 }}><td style={{ ...cell, textAlign: 'left' }}>All</td><td style={cell}>{money(d.cash)}</td><td style={cell}>{money(d.card)}</td><td style={cell}>{money(d.total)}</td></tr>
          </tbody>
        </table>))}
    </div>
  )
}
