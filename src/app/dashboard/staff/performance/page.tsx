'use client'
/** TEAM-4 — sales and hours per person. It was a tab on the Staff page; every /dashboard/staff?tab=performance link lands here. */
import React, { useEffect, useState } from 'react'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { JoinCreditPanel } from '@/components/loyalty/JoinCreditPanel'
import { btn } from '@/components/staff/hr-ui'
import { formatAuDate } from '@/lib/date-au'
import type { Performance } from '@/lib/staff/performance'

const G = '#7FB897'
const card: React.CSSProperties = { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 10, padding: 16 }

const COLORS = ['#2D5240','#3F7D5F','#8A6A2F','#9A4F45','#4A6572','#5E7A3A']
const ini = (n: string) => n.split(' ').map(x => x[0]).join('').toUpperCase().slice(0, 2)
const avatarBg = (n: string) => COLORS[(n.charCodeAt(0) ?? 0) % COLORS.length]
function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  return <div style={{ width: size, height: size, borderRadius: '50%', background: avatarBg(name), display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.36, fontWeight: 700, color: '#fff', flexShrink: 0 }}>{ini(name)}</div>
}

const PERIODS = [7, 30, 90] as const
const usd = (c: number) => '$' + Math.round(c / 100).toLocaleString('en-AU')

function PerformanceTab() {
  const [period, setPeriod] = useState<number>(30), [d, setD] = useState<Performance | null | 'failed'>(null)
  useEffect(() => { let on = true; setD(null); fetch(`/api/staff/performance?days=${period}`).then(r => (r.ok ? r.json() : Promise.reject(new Error()))).then((j: Performance) => { if (on) setD(j) }).catch(() => { if (on) setD('failed') }); return () => { on = false } }, [period])
  const best = d && d !== 'failed' ? Math.max(1, ...d.people.map(p => p.per_hour_cents ?? 0)) : 1, muted = 'var(--text-secondary, #A8B5A8)'
  return (
    <div>
      <div role="group" aria-label="Period" style={{ display: 'flex', gap: 8, marginBottom: 10 }}>{PERIODS.map(p => <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)} style={btn(period === p)}>{p} days</button>)}</div>
      {d === null && <div aria-busy="true" style={{ height: 160, borderRadius: 12, background: 'var(--bg-surface)' }} />}
      {d === 'failed' && <p style={{ fontSize: 15 }}>This could not be loaded. Reload the page.</p>}
      {d && d !== 'failed' && <>
        <p style={{ fontSize: 14, color: muted, margin: '0 0 10px' }}>{formatAuDate(d.from)} to {formatAuDate(d.to)}, sales and hours over the same days.{d.unnamed ? ` ${d.unnamed} ${d.unnamed === 1 ? 'sale has' : 'sales have'} no staff name and ${d.unnamed === 1 ? 'is' : 'are'} not counted here.` : ''}</p>
        {!d.people.length && <p style={{ fontSize: 15 }}>No sales with a staff name, and no hours worked, in this period.</p>}
        {d.people.map((r, i) => (
          <div key={r.name} style={{ ...card, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 15, width: 22, textAlign: 'center', color: muted }}>{i + 1}</span><Avatar name={r.name} size={34} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginBottom: 4, fontSize: 15 }}><b style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{r.name}</b><b>{r.per_hour_cents === null ? 'no hourly figure' : `${usd(r.per_hour_cents)} an hour`}</b></div>
              <div style={{ height: 4, background: 'rgba(127,127,127,0.18)', borderRadius: 2, marginBottom: 4 }}><div style={{ height: 4, width: `${Math.round(((r.per_hour_cents ?? 0) / best) * 100)}%`, background: G, borderRadius: 2 }} /></div>
              <p style={{ fontSize: 14, color: muted, margin: 0 }}>{r.count ? `${usd(r.sales_cents)} from ${r.count} ${r.count === 1 ? 'sale' : 'sales'}, ${usd(r.sales_cents / r.count)} each` : 'no sales under this name'}. {r.hours ? `${r.hours.toFixed(1)} hours worked` : 'No hours on the clock under this name'}.</p>
            </div>
          </div>
        ))}
        <p style={{ fontSize: 14, color: muted, lineHeight: 1.5 }}>Sales go to the name on the till, hours to the name on the clock. If they differ, the same person shows twice.</p>
      </>}
    </div>
  )
}

export default function PerformancePage() {
  const { business } = useBusinessContext()
  const bid = business?.id ?? ''
  return (
    <div className="m-pad" style={{ padding: 24, maxWidth: 1000, color: '#e8ede7' }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 14px' }}>Performance</h1>
      {bid && <PerformanceTab key={bid} />}
      {bid && <div style={{ marginTop: 16 }}><JoinCreditPanel key={bid} /></div>}
    </div>
  )
}
