'use client'
import { useEffect, useState } from 'react'
import { costCell, formatUsd, type UsageSummary, type UsageBucket, type UsageWindow } from '@/lib/aria/usage-breakdown'

/**
 * PARITY-15A PHASE 4 — usage & spend by feature and model, 7 or 30 days, on /dashboard/settings/ai-usage.
 *
 * Every cost goes through `costCell` / `formatUsd`: a call with no recorded cost reads "unknown",
 * never US$0.00, and calls stored as 0¢ that used tokens say so. Amounts are US$ because the ledger
 * column is US cents and no exchange rate is stored to convert honestly.
 */

type Payload = UsageSummary & { truncated?: boolean }

const card: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--divider)', borderRadius: 12, padding: '16px 18px' }
const label: React.CSSProperties = { fontSize: 11, color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em' }

function BucketList({ title, buckets, totalKnown }: { title: string; buckets: UsageBucket[]; totalKnown: number }) {
  return (
    <section style={card} aria-label={title}>
      <h3 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 8px' }}>{title}</h3>
      {buckets.length === 0 ? (
        <p style={{ fontSize: 12, color: 'var(--text-tertiary)', margin: 0 }}>No AI calls in this window.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {buckets.map(b => {
            const cell = costCell(b)
            const share = totalKnown > 0 ? Math.round((b.known_cost_cents / totalKnown) * 100) : 0
            return (
              <li key={b.key + b.label} style={{ padding: '10px 0', borderTop: '1px solid var(--divider)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary)', minWidth: 0, overflowWrap: 'anywhere' }}>{b.label}</span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>{cell.amount}</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 2 }}>
                  {b.calls} call{b.calls === 1 ? '' : 's'}
                  {b.failed_calls > 0 ? ` · ${b.failed_calls} failed` : ''}
                  {' · '}{(b.input_tokens + b.output_tokens).toLocaleString('en-AU')} tokens
                  {cell.note ? ` · ${cell.note}` : ''}
                </div>
                {totalKnown > 0 && b.known_cost_cents > 0 && (
                  <div style={{ height: 4, background: 'var(--bg-input)', borderRadius: 2, marginTop: 6, overflow: 'hidden' }}
                    role="img" aria-label={`${share}% of recorded spend`}>
                    <div style={{ width: `${Math.max(2, share)}%`, height: '100%', background: '#7FB897' }} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export function UsageBreakdown() {
  const [days, setDays] = useState<UsageWindow>(30)
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true); setError(null)
    fetch('/api/aria/usage/breakdown?days=' + days)
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error((j as { error?: string }).error ?? 'AI usage could not be read just now')
        return j as Payload
      })
      .then(j => { if (!cancelled) setData(j) })
      .catch(e => { if (!cancelled) { setError((e as Error).message); setData(null) } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [days])

  const total = data ? costCell({ ...data.totals }) : null
  const maxDay = data ? Math.max(1, ...data.daily.map(d => d.known_cost_cents)) : 1

  return (
    <section aria-labelledby="usage-breakdown-h" style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 22 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <h2 id="usage-breakdown-h" style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Usage &amp; spend by feature</h2>
        <div role="group" aria-label="Time window" style={{ display: 'flex', gap: 6 }}>
          {([7, 30] as UsageWindow[]).map(d => (
            <button key={d} onClick={() => setDays(d)} aria-pressed={days === d}
              style={{ padding: '6px 12px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer',
                border: '1px solid var(--divider)', background: days === d ? '#2D5240' : 'transparent',
                color: days === d ? '#fff' : 'var(--text-secondary)' }}>
              {d} days
            </button>
          ))}
        </div>
      </div>

      <div role="status" aria-live="polite" style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
        {loading ? 'Reading AI usage…' : error ? '' : data ? `Showing the last ${data.window_days} days.` : ''}
      </div>

      {error && (
        <div role="alert" style={{ ...card, borderColor: 'rgba(245,158,11,0.4)', fontSize: 13, color: 'var(--text-secondary)' }}>
          {error}. Nothing below is a zero — it could not be read.
        </div>
      )}

      {data && !error && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 12 }}>
            <div style={card}>
              <div style={label}>Recorded spend</div>
              <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', marginTop: 6 }}>
                {data.truncated ? 'at least ' : ''}{data.total_cost_cents === null ? 'unknown' : formatUsd(data.total_cost_cents)}
              </div>
              {total?.note && <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 4 }}>{total.note}</div>}
            </div>
            <div style={card}>
              <div style={label}>AI calls</div>
              <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', marginTop: 6 }}>{data.totals.calls.toLocaleString('en-AU')}</div>
              {data.totals.failed_calls > 0 && <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 4 }}>{data.totals.failed_calls} failed</div>}
            </div>
            <div style={card}>
              <div style={label}>Tokens</div>
              <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', marginTop: 6 }}>{(data.totals.input_tokens + data.totals.output_tokens).toLocaleString('en-AU')}</div>
              <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 4 }}>{data.totals.input_tokens.toLocaleString('en-AU')} in · {data.totals.output_tokens.toLocaleString('en-AU')} out</div>
            </div>
          </div>

          {data.truncated && (
            <p role="note" style={{ fontSize: 12, color: '#F59E0B', margin: 0 }}>
              More calls than this page reads at once — totals are a floor, not the full figure.
            </p>
          )}

          <section style={card} aria-label="Recorded spend per day">
            <h3 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 10px' }}>Per day (Melbourne time)</h3>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 90 }}>
              {data.daily.map(d => (
                <div key={d.date} title={`${d.date}: ${formatUsd(d.known_cost_cents)} · ${d.calls} calls${d.unknown_cost_calls ? ` · ${d.unknown_cost_calls} unknown cost` : ''}`}
                  role="img" aria-label={`${d.date}: ${formatUsd(d.known_cost_cents)} recorded, ${d.calls} calls${d.unknown_cost_calls ? `, ${d.unknown_cost_calls} with unknown cost` : ''}`}
                  style={{ flex: 1, minWidth: 2, height: `${d.known_cost_cents > 0 ? Math.max(4, (d.known_cost_cents / maxDay) * 100) : d.calls > 0 ? 2 : 0}%`,
                    background: d.unknown_cost_calls > 0 ? '#F59E0B' : '#7FB897', borderRadius: '2px 2px 0 0' }} />
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-tertiary)', marginTop: 4 }}>
              <span>{data.daily[0]?.date.slice(5)}</span><span>{data.daily[data.daily.length - 1]?.date.slice(5)}</span>
            </div>
          </section>

          <BucketList title="By feature" buckets={data.by_feature} totalKnown={data.totals.known_cost_cents} />
          <BucketList title="By model" buckets={data.by_model} totalKnown={data.totals.known_cost_cents} />

          <p style={{ fontSize: 11, color: 'var(--text-tertiary)', margin: 0 }}>
            Amounts are in US dollars, as charged by the AI providers. Costs are stored in whole cents, so a call cheaper than 1¢ shows as 0¢ and is
            flagged; a call whose cost was not recorded shows as unknown, not zero.
          </p>
        </>
      )}
    </section>
  )
}
