'use client'
import { useReader } from '@/lib/query/use-read'
/** TEAM-4 — sales and hours per person. It was a tab on the Staff page; every /dashboard/staff?tab=performance link lands here. */
import React, { useEffect, useState } from 'react'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { JoinCreditPanel } from '@/components/loyalty/JoinCreditPanel'
import { addDaysYmd } from '@/lib/date-au'
import { venueToday, venueDayWindow } from '@/lib/staff/schedule-week'

const G = '#7FB897'
const card: React.CSSProperties = { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 10, padding: 16 }
const tabBtnStyle = (a: boolean): React.CSSProperties => ({ padding: '6px 16px', borderRadius: 7, border: `1px solid ${a ? 'rgba(127,184,151,0.4)' : 'rgba(255,255,255,0.08)'}`, background: a ? 'rgba(127,184,151,0.1)' : 'transparent', color: a ? G : 'rgba(255,255,255,0.5)', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' })


interface TS { staff_name: string; clock_out: string | null; total_minutes: number | null }
interface PerfRow { name: string; revenue: number; count: number; hours: number }
const COLORS = ['#6366f1','#10b981','#f59e0b','#ef4444','#8b5cf6','#06b6d4']
const ini = (n: string) => n.split(' ').map(x => x[0]).join('').toUpperCase().slice(0, 2)
const avatarBg = (n: string) => COLORS[(n.charCodeAt(0) ?? 0) % COLORS.length]
function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  return <div style={{ width: size, height: size, borderRadius: '50%', background: avatarBg(name), display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.36, fontWeight: 700, color: '#fff', flexShrink: 0 }}>{ini(name)}</div>
}

function useVenueTz(): string | null {
  const { business } = useBusinessContext()
  return (business as unknown as { timezone?: string | null } | null)?.timezone ?? null
}
const q = (w: { from: string; to: string }) => `from=${encodeURIComponent(w.from)}&to=${encodeURIComponent(w.to)}`

function PerformanceTab({ bid }: { bid: string }) {
  const [rows, setRows] = useState<PerfRow[]>([])
  const [period, setPeriod] = useState(30)
  const [loading, setLoading] = useState(false)
  const tz = useVenueTz(), read = useReader()

  useEffect(() => {
    if (!bid) return
    setLoading(true)
    const since = new Date(Math.floor(Date.now() / 3600_000) * 3600_000 - period * 86400000).toISOString()   // to the hour, so the address stays the same
    const todayV = venueToday(tz) // FIX-ROUND-5 P2 — the last 7 venue days, venue midnight to venue midnight
    Promise.all([
      read<{ sales?: Array<Record<string, unknown>> }>(`/api/pos/sales?business_id=${bid}&limit=2000&since=${since}`, { what: 'sales by person' }),
      read<{ sessions?: TS[] }>(`/api/pos/timesheets?${q(venueDayWindow(addDaysYmd(todayV, -7), todayV, tz))}`, { what: 'hours by person' }),
    ]).then(([sl, ts]) => {
      const sm: Record<string, { revenue: number; count: number }> = {}
      ;(sl.sales ?? []).filter((s: Record<string, unknown>) => s.status === 'completed' && s.served_by).forEach((s: Record<string, unknown>) => {
        const k = s.served_by as string; sm[k] = sm[k] ?? { revenue: 0, count: 0 }; sm[k].revenue += Number(s.total_amount ?? 0); sm[k].count++
      })
      const hm: Record<string, number> = {}
      ;(ts.sessions ?? []).filter((s: TS) => s.clock_out).forEach((s: TS) => { hm[s.staff_name] = (hm[s.staff_name] ?? 0) + (s.total_minutes ?? 0) / 60 })
      const all = new Set([...Object.keys(sm), ...Object.keys(hm)])
      const data: PerfRow[] = [...all].map(name => ({ name, revenue: sm[name]?.revenue ?? 0, count: sm[name]?.count ?? 0, hours: hm[name] ?? 0 }))
      data.sort((a, b) => (b.hours > 0 ? b.revenue / b.hours : 0) - (a.hours > 0 ? a.revenue / a.hours : 0))
      setRows(data); setLoading(false)
    }).catch(() => setLoading(false))
  }, [bid, period, tz, read])

  const MEDALS = ['🥇', '🥈', '🥉']
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        {[7, 30, 90].map(p => <button key={p} onClick={() => setPeriod(p)} style={tabBtnStyle(period === p)}>{p}d</button>)}
      </div>
      {loading ? <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)' }}>Loading…</p>
        : rows.length === 0 ? <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)' }}>No sales with a staff name, and no hours worked, in this period.</p>
        : rows.map((r, i) => {
          const rph = r.hours > 0 ? r.revenue / r.hours : 0
          const best = (() => { const b = rows[0]; return b.hours > 0 ? b.revenue / b.hours : 1 })()
          return (
            <div key={r.name} style={{ ...card, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 20, width: 28, textAlign: 'center' }}>{MEDALS[i] ?? i + 1}</span>
              <Avatar name={r.name} size={34} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{r.name}</span>
                  <span style={{ fontSize: 12, color: G, fontWeight: 700 }}>${Math.round(r.revenue).toLocaleString()}</span>
                </div>
                <div style={{ height: 4, background: 'rgba(255,255,255,0.06)', borderRadius: 2, marginBottom: 4 }}>
                  <div style={{ height: 4, width: `${Math.round((rph / (best || 1)) * 100)}%`, background: 'linear-gradient(90deg,#1D9E75,#7FB897)', borderRadius: 2 }} />
                </div>
                <p style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', margin: 0 }}>{r.count} sales · ${r.count > 0 ? Math.round(r.revenue / r.count) : 0} avg · {r.hours.toFixed(1)}h worked · <strong style={{ color: G }}>${rph.toFixed(0)}/hr</strong></p>
              </div>
            </div>
          )
        })}
    </div>
  )
}

export default function PerformancePage() {
  const { business } = useBusinessContext()
  const bid = business?.id ?? ''
  return (
    <div className="m-pad" style={{ padding: 24, maxWidth: 1000, color: '#e8ede7' }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 14px' }}>Performance</h1>
      {bid && <PerformanceTab bid={bid} />}
      {bid && <div style={{ marginTop: 16 }}><JoinCreditPanel key={bid} /></div>}
    </div>
  )
}
