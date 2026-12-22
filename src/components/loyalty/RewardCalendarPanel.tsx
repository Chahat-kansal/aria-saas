'use client'
// STEAL-1 P2 — quiet times this venue has, and which of its own rewards could fill them.
import { useCallback, useEffect, useState } from 'react'
import { formatAuDate } from '@/lib/date-au'
import type { RewardCalendar } from '@/lib/loyalty/reward-calendar-store'

const muted = 'var(--text-secondary, #A8B5A8)'
const box: React.CSSProperties = { background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--divider, rgba(232,237,231,0.06))', borderRadius: 12, padding: 16, color: 'var(--text-primary, #E8EDE7)' }
const line: React.CSSProperties = { margin: '6px 0 0', fontSize: 13, lineHeight: 1.5, color: muted }
const btn: React.CSSProperties = { minHeight: 44, display: 'inline-flex', alignItems: 'center', padding: '0 16px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#E8EDE7', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'none' }
const STATUS: Record<string, string> = { pending: 'Waiting for your decision', approved: 'Approved, but it could not be put up', executed: 'Approved and scheduled' }

export function RewardCalendarPanel({ slug }: { slug: string | null }) {
  const [cal, setCal] = useState<RewardCalendar | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError('')
    try {
      const r = await fetch('/api/loyalty/reward-calendar')
      if (!r.ok) throw new Error()
      setCal(await r.json())
    } catch { setError('Could not work out your quiet times. Please try again.') }
  }, [])
  useEffect(() => { void load() }, [load])

  async function ask(key: string) {
    setBusy(key); setError('')
    const r = await fetch('/api/loyalty/reward-calendar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) }).catch(() => null)
    const d = await r?.json().catch(() => null)
    setBusy(null)
    if (!r?.ok) { setError(d?.error ?? 'That could not be saved. Please try again.'); return }
    await load()
  }

  return (
    <section style={box} aria-label="Rewards for quiet times">
      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Rewards for quiet times</h2>
      <p style={line}>Aria reads your last 8 weeks of sales, finds the times that are usually slow, and matches them with rewards you already have. Nothing runs until you approve it.</p>
      {error && <p role="alert" style={{ ...line, color: '#ef4444' }}>{error}</p>}
      {!cal && !error && <p style={line}>Reading your sales…</p>}
      {cal?.nothing && <p style={{ ...line, color: 'inherit' }}>{cal.nothing}</p>}
      {cal?.proposals.map(p => (
        <article key={p.key} style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--divider, rgba(232,237,231,0.08))' }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{p.reward.name}</h3>
          <p style={{ ...line, color: 'inherit' }}>{p.when}, {formatAuDate(p.date)}{p.reward.points ? ' (' + p.reward.points + ' points, as now)' : ''}</p>
          <p style={line}>{p.why}</p>
          <p style={line}>{p.cost_text}</p>
          <p style={line}>{p.worth_it_text}</p>
          <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            {p.decision
              ? <>
                  <span style={{ fontSize: 13 }}>{STATUS[p.decision.status] ?? p.decision.status}</span>
                  {p.decision.status === 'pending' && slug && <a style={btn} href={'/owner/' + slug + '/decisions?open=' + p.decision.id}>Review and approve</a>}
                </>
              : <button type="button" style={btn} disabled={busy !== null} onClick={() => void ask(p.key)}>{busy === p.key ? 'Adding…' : 'Add to my decisions'}</button>}
          </div>
        </article>
      ))}
      {!!cal?.past.length && (
        <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--divider, rgba(232,237,231,0.08))' }}>
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>How earlier ones went</h3>
          {cal.past.map(r => <p key={r.id} style={line}>{r.title}, {r.when}: {r.sales} {r.sales === 1 ? 'sale' : 'sales'}. That time usually has {Math.round(r.usual * 10) / 10}. One run is not proof either way.</p>)}
        </div>
      )}
    </section>
  )
}
