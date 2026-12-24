'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import type { Comparison, Line } from '@/lib/aria/similar/compare'

/**
 * FEAT-186 (#38) — YOU AND SHOPS LIKE YOURS. Three shares of sales, each drawn on the range the tax office publishes
 * for that kind and size of shop. What is not known is said, with the one place to add it.
 */
const card: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--divider)', borderRadius: 14, padding: 16, marginBottom: 14 }
const muted: React.CSSProperties = { fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }
const link: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', textDecoration: 'underline', textUnderlineOffset: 3 }
const WORD: Record<Line['verdict'], string> = { in: 'Usual', above: 'High', below: 'Low', unknown: 'Not known' }
const MARK: Record<Line['verdict'], string> = { in: '#7FB897', above: '#E3A23C', below: '#6FA8DC', unknown: 'transparent' }

/** The band and the owner's mark on one scale. The words under it say the same thing, so it is hidden from screen readers. */
function Scale({ l }: { l: Line }) {
  if (!l.range) return null
  const top = Math.max(l.range[1], l.yours ?? 0) * 1.25, at = (n: number) => Math.min(100, (n / top) * 100) + '%'
  return (
    <div aria-hidden style={{ position: 'relative', height: 34, margin: '12px 0 6px' }}>
      <div style={{ position: 'absolute', top: 13, left: 0, right: 0, height: 8, borderRadius: 4, background: 'var(--divider)' }} />
      <div style={{ position: 'absolute', top: 13, height: 8, borderRadius: 4, background: 'rgba(127,184,151,.75)', left: at(l.range[0]), width: ((l.range[1] - l.range[0]) / top) * 100 + '%' }} />
      {l.yours !== null && <div style={{ position: 'absolute', top: 4, left: at(l.yours), width: 6, height: 26, marginLeft: -3, borderRadius: 3, background: MARK[l.verdict], boxShadow: '0 0 0 2px var(--bg-surface)' }} />}
    </div>
  )
}

export default function ComparePage() {
  const [data, setData] = useState<{ comparison: Comparison; groups: Array<{ key: string; label: string }> } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [group, setGroup] = useState('')

  const load = useCallback(async (g: string) => {
    setError(null)
    try {
      const r = await fetch('/api/aria/similar' + (g ? '?group=' + encodeURIComponent(g) : ''))
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'Your figures could not be read just now.')
      setData(j)
    } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => { void load(group) }, [load, group])

  const c = data?.comparison
  return (
    <div className="m-full" style={{ maxWidth: 720, margin: '0 auto', padding: '20px 14px 90px' }}>
      <h1 style={{ fontSize: 24, fontWeight: 800, margin: '0 0 6px', color: 'var(--text-primary)' }}>You and shops like yours</h1>
      <p style={{ ...muted, marginBottom: 14 }}>Where each dollar of sales goes, beside what the tax office sees from shops of your kind and size.</p>

      {error && <div role="alert" style={card}><p style={muted}>{error}</p><button type="button" onClick={() => void load(group)} style={{ minHeight: 44, marginTop: 10, padding: '0 16px', borderRadius: 10, border: '1px solid var(--divider)', background: '#2D5240', color: '#fff', fontWeight: 700, fontSize: 14 }}>Try again</button></div>}
      {!data && !error && <p style={muted} role="status">Reading your sales, costs and timesheets…</p>}

      {data && c && !error && (
        <>
          <label htmlFor="cmp-group" style={{ ...muted, display: 'block', marginBottom: 4 }}>Compare with</label>
          <select id="cmp-group" value={group || c.group || ''} onChange={e => setGroup(e.target.value)}
            style={{ width: '100%', minHeight: 44, fontSize: 16, padding: '0 12px', borderRadius: 10, border: '1px solid var(--divider)', background: 'var(--bg-input)', color: 'var(--text-primary)', marginBottom: 14 }}>
            {!c.group && <option value="">Choose a kind of shop</option>}
            {data.groups.map(g => <option key={g.key} value={g.key}>{g.label}</option>)}
          </select>

          {c.reason && <div style={card}><p style={{ ...muted, color: 'var(--text-primary)' }}>{c.reason}</p></div>}
          {c.band && c.yearly !== null && <p style={{ ...muted, marginBottom: 12 }}>Your sales come to about <b style={{ color: 'var(--text-primary)' }}>${Math.round(c.yearly).toLocaleString('en-AU')}</b> a year without GST, so you are beside {c.plural} with {c.band}.</p>}

          {c.lines.map(l => (
            <section key={l.key} style={card} aria-label={l.title}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>{l.title}</h2>
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{WORD[l.verdict]}</span>
              </div>
              <p style={{ margin: '4px 0 0', color: 'var(--text-primary)', fontSize: 15 }}>
                {l.yours !== null ? <><b style={{ fontSize: 26, fontWeight: 800 }}>{l.yours}%</b> of sales</> : l.range ? 'Yours: unknown' : ''}
                {l.range && <span style={{ ...muted, display: 'block' }}>Usual: {l.range[0]}% to {l.range[1]}%{l.average !== null ? ', average ' + l.average + '%' : ''}</span>}
              </p>
              <Scale l={l} />
              <p style={muted}>{l.says}</p>
              {l.fix && <Link href={l.fix.href} style={link}>{l.fix.label}</Link>}
              {(l.verdict === 'above' || l.verdict === 'below') && <Link href={'/dashboard/ask-aria?q=' + encodeURIComponent('My ' + l.title.toLowerCase() + ' is ' + l.yours + '% of sales and the usual range is ' + l.range![0] + '% to ' + l.range![1] + '%. Why might that be, and what would you do first?')} style={link}>Ask Aria why</Link>}
            </section>
          ))}

          {c.source.url && (
            <p style={{ ...muted, fontSize: 13 }}>
              Ranges: <a href={c.source.url} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>Australian Taxation Office small business benchmarks</a>, {c.source.year} tax returns, read {c.source.read_on}. Yours: costs and wages over the last 28 days, without super; sales over a year, or since you started. Being outside a range is not wrong by itself.
            </p>
          )}
        </>
      )}
    </div>
  )
}
