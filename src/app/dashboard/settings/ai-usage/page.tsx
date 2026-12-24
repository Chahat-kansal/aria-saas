'use client'
import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { DailyLimitCard } from '@/components/dashboard/DailyLimitCard'
import { UsageBreakdown } from '@/components/dashboard/UsageBreakdown'
import { AnswerFeedbackBacklog } from '@/components/dashboard/AnswerFeedbackBacklog'
import { formatUsd } from '@/lib/aria/usage-breakdown'
import { usageCaveat } from '@/lib/aria/ai-usage-month'
import { centsAxisTick, nonZeroDays, auDayMonth } from '@/lib/ui/usage-chart'
import { loadJson } from '@/lib/ui/load-json'
import { planLabel } from '@/lib/plans/plan-badge'

interface Usage {
  tier: string; budget_cents: number; sonnet_used_cents: number; total_this_month_cents: number; percent_used: number
  daily: { date: string; cents: number; unknown_calls?: number; sub_cent_calls?: number }[]
  by_feature: { feature: string; cents: number; unknown_calls?: number; sub_cent_calls?: number }[]
  currency?: 'USD'
  unknown_cost_calls_this_month?: number
  sub_cent_calls_this_month?: number
}

// FIX-SAFETY-1 P5 — every figure on this page is US cents (aria_ai_calls.cost_usd_cents). It was
// labelled "A$" with no conversion; no exchange rate is stored anywhere to convert with, so the
// honest label is US$ — the same formatter the breakdown below already uses.
const fmt = (cents: number) => formatUsd(cents)
const card: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--divider)', borderRadius: 12, padding: '18px 20px' }

export default function AiUsagePage() {
  const { business } = useBusinessContext()
  const [usage, setUsage] = useState<Usage | null>(null)
  const [loading, setLoading] = useState(true)
  // FIX-MOBILE-2 — RULE 7: an error response used to fall through to "No usage data yet." and a
  // slow/hung request left "Loading…" up indefinitely (~25 s seen in the phone audit). Now: a 45 s
  // timeout, the error is shown with Retry, and "no data" only means no data.
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!business) return
    let cancelled = false
    setLoading(true); setLoadError(null)
    loadJson<Usage>('/api/dashboard/ai-usage', { timeoutMs: 45000, what: 'AI usage' })
      .then(d => { if (!cancelled) setUsage(d) })
      .catch(e => { if (!cancelled) { setLoadError(e instanceof Error ? e.message : 'AI usage could not be read.'); setUsage(null) } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [business, attempt])

  const pctColor = (usage?.percent_used ?? 0) >= 100 ? '#F87171' : (usage?.percent_used ?? 0) >= 80 ? '#F59E0B' : '#00B140'

  return (
    <div className="m-full" style={{ maxWidth: 860, margin: '0 auto', padding: '28px 16px', fontFamily: "'Manrope', system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4 }}>AI usage</h1>
      <p style={{ fontSize: 13, color: 'var(--text-tertiary)', marginBottom: 22 }}>How much premium AI you&apos;ve used this month. After your budget, Aria stays available on lite mode.</p>

      {loading ? (
        <p style={{ color: 'var(--text-tertiary)' }}>Loading…</p>
      ) : loadError ? (
        <div role="alert" style={{ ...card, borderColor: 'rgba(248,113,113,0.3)', background: 'rgba(248,113,113,0.06)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, color: 'var(--text-secondary)', flex: 1, minWidth: 200 }}>{loadError} Nothing here is a zero — it could not be read.</span>
          <button onClick={() => setAttempt(a => a + 1)} style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid var(--divider)', background: '#2D5240', color: '#9AD0B2', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Retry</button>
        </div>
      ) : !usage ? (
        <p style={{ color: 'var(--text-tertiary)' }}>No usage data yet.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 14 }}>
            <div style={card}>
              <div style={{ fontSize: 11, color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>This month</div>
              <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', marginTop: 6 }}>{fmt(usage.total_this_month_cents)}</div>
              {usageCaveat(usage.unknown_cost_calls_this_month ?? 0, usage.sub_cent_calls_this_month ?? 0) && (
                <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 2 }}>{usageCaveat(usage.unknown_cost_calls_this_month ?? 0, usage.sub_cent_calls_this_month ?? 0)}</div>
              )}
            </div>
            <div style={card}>
              <div style={{ fontSize: 11, color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Premium budget</div>
              <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', marginTop: 6 }}>{fmt(usage.budget_cents)}</div>
              <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 2, textTransform: 'capitalize' }}>{/* FIX-ROUND-4A P5 — the shared plan label (was the subscription tier, "starter", during a Pro trial). */}{business ? planLabel(business) : usage.tier} plan</div>
            </div>
            <div style={card}>
              <div style={{ fontSize: 11, color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Premium used</div>
              <div style={{ fontSize: 26, fontWeight: 800, color: pctColor, marginTop: 6 }}>{usage.percent_used}%</div>
              <div style={{ height: 6, background: 'var(--bg-input)', borderRadius: 3, overflow: 'hidden', marginTop: 8 }}>
                <div style={{ height: '100%', width: `${usage.percent_used}%`, background: pctColor, borderRadius: 3 }} />
              </div>
            </div>
          </div>

          {usage.percent_used >= 100 && (
            <div style={{ ...card, borderColor: 'rgba(248,113,113,0.3)', background: 'rgba(248,113,113,0.06)', display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 13, color: 'var(--text-secondary)', flex: 1 }}>⚡ You&apos;re in lite mode for the rest of this month. Upgrade for a larger premium AI budget.</span>
              <Link href="/dashboard/billing" style={{ padding: '8px 16px', borderRadius: 8, background: 'var(--violet)', color: '#fff', fontSize: 13, fontWeight: 700, textDecoration: 'none' }}>Upgrade</Link>
            </div>
          )}

          <div style={card}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 12 }}>Last 30 days <span style={{ fontWeight: 400, color: 'var(--text-tertiary)', fontSize: 11 }}>(US$, recorded costs)</span></div>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={usage.daily} margin={{ left: 0, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--divider)" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 9, fill: 'var(--text-tertiary)' }} interval={4} tickFormatter={v => auDayMonth(String(v))} />
                {/* FIX-MOBILE-2 — was `$${(v/100).toFixed(0)}`, so every tick under $1 read "$0" ($1, $0, $0, $0, $0). */}
                <YAxis tick={{ fontSize: 10, fill: 'var(--text-tertiary)' }} tickFormatter={v => 'US' + centsAxisTick(Number(v), Math.max(0, ...usage.daily.map(d => d.cents)))} width={56} allowDecimals={false} />
                <Tooltip formatter={(value) => fmt(Number(value ?? 0))} labelFormatter={l => auDayMonth(String(l))} contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--divider)', borderRadius: 8, fontSize: 12 }} />
                {/* FIX-MOBILE-2 — solid sage fill (design system) and no entry animation: the audit saw an empty
                    chart while A$0.58 had been spent. Cause not proven; both of these remove a way for bars
                    to render invisible. */}
                <Bar dataKey="cents" fill="#7FB897" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
            {/* FIX-MOBILE-2 — the same numbers as text, so the spend is readable even if the chart is not. */}
            {(() => {
              const days = nonZeroDays(usage.daily)
              if (days.length === 0) return <p style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 8 }}>No priced AI calls in the last 30 days.</p>
              return (
                <p style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 8, lineHeight: 1.6 }}>
                  {days.map(d => `${auDayMonth(d.date)}: ${fmt(d.cents)}`).join(' · ')}
                </p>
              )
            })()}
          </div>

          <div style={card}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 12 }}>By feature (this month)</div>
            {usage.by_feature.length === 0 ? (
              <p style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>No AI usage yet this month.</p>
            ) : usage.by_feature.map(f => (
              <div key={f.feature} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, padding: '8px 0', borderTop: '1px solid var(--divider)' }}>
                <span style={{ color: 'var(--text-secondary)', textTransform: 'capitalize' }}>{f.feature}</span>
                <span style={{ textAlign: 'right' }}>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{(f.unknown_calls ?? 0) > 0 && f.cents === 0 && !(f.sub_cent_calls ?? 0) ? 'unknown' : fmt(f.cents)}</span>
                  {usageCaveat(f.unknown_calls ?? 0, f.sub_cent_calls ?? 0) && (
                    <span style={{ display: 'block', fontSize: 11, color: 'var(--text-tertiary)' }}>{usageCaveat(f.unknown_calls ?? 0, f.sub_cent_calls ?? 0)}</span>
                  )}
                </span>
              </div>
            ))}
          </div>

          <div style={{ textAlign: 'center' }}>
            <Link href="/dashboard/billing" style={{ fontSize: 13, color: 'var(--text-violet)', fontWeight: 600, textDecoration: 'none' }}>Need more premium AI? Upgrade your plan →</Link>
          </div>
        </div>
      )}

      {/* FEAT-186 (P5) — the owner's own daily limit. */}
      <DailyLimitCard />

      {/* PARITY-15A PHASE 4 — 7/30-day usage & spend by feature and model; unknown cost is "unknown", never 0 */}
      <UsageBreakdown />

      {/* PARITY-FEAT-1 P1 — the answers owners marked 👎: Aria's eval / learning backlog. */}
      <AnswerFeedbackBacklog />
    </div>
  )
}
