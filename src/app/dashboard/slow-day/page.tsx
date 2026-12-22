'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { AriaSays } from '@/components/dashboard/AriaSays'
import { SLOW_DAY_NOT_ENOUGH_DATA } from '@/lib/aria/slow-day-rank'

interface PromoIdea {
  title: string
  description: string
  discount: string
  channel: string
  /** FIX-ROUND-3A — no longer returned: there is no history to compute an uplift from. */
  estimated_uplift?: string
  message_template: string
}

interface Baseline { slow_day: string; slow_day_avg: number; overall_daily_avg: number; weeks_of_history: number }

interface SlowDay {
  day: string
  dow: number
  avg_revenue: number
  vs_best: number
  transactions: number
}

const C = {
  bg: 'var(--bg-base)', card: 'var(--bg-surface)', text: 'var(--text-primary)',
  muted: 'var(--text-secondary)', dim: 'var(--text-tertiary)',
  green: '#22C55E', amber: '#F59E0B', violet: '#7FB897', red: '#EF4444',
  border: 'rgba(255,255,255,0.07)',
}

const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
const CHANNEL_ICONS: Record<string,string> = { sms:'📱', email:'✉️', social:'📣', instore:'🏪', all:'🎯' }

export default function SlowDayPage() {
  const { business } = useBusinessContext()
  const [slowDays, setSlowDays] = useState<SlowDay[]>([])
  const [ideas, setIdeas] = useState<PromoIdea[]>([])
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [sentMsg, setSentMsg] = useState<string | null>(null)
  // FIX-ROUND-3A — honest empty state (shared threshold with /dashboard/churn) and the real baseline.
  const [notEnough, setNotEnough] = useState<string | null>(null)
  const [baseline, setBaseline] = useState<Baseline | null>(null)
  const [ideasNote, setIdeasNote] = useState<string | null>(null)
  const chartRef = useRef<HTMLCanvasElement>(null)
  const chartInstance = useRef<unknown>(null)

  const load = useCallback(async () => {
    if (!business?.id) return
    setLoading(true)
    try {
      // FIX-ROUND-3A Phase 1 — this page used to rank weekdays from its own client-side copy of the
      // maths with no threshold, so a business with zero sales got "Slowest day Sun / Busiest day
      // Sat" (phone audit 2, N2). It now reads the canonical computation (computeSlowDay via
      // /api/aria/slow-day-analysis) — the same one, and the same threshold, /dashboard/churn uses.
      const res = await fetch('/api/aria/slow-day-analysis?business_id=' + business.id)
      const d = await res.json() as {
        days?: Array<{ day: string; avg: number; pct: number; calendar_days?: number }>
        insufficient_data?: boolean
        message?: string
        error?: string
      }
      if (!res.ok) throw new Error(d.error ?? 'slow-day analysis failed (' + res.status + ')')
      if (d.insufficient_data || !d.days?.length) {
        setSlowDays([])
        setSelectedDay(null)
        setNotEnough(d.message ?? SLOW_DAY_NOT_ENOUGH_DATA)
      } else {
        const rows = d.days.map(x => ({ day: x.day, dow: DAYS.indexOf(x.day), avg_revenue: (Number(x.avg) || 0) / 100, transactions: x.calendar_days ?? 0 }))
        const best = Math.max(...rows.map(r => r.avg_revenue))
        const result = rows
          .map(r => ({ ...r, vs_best: best > 0 ? Math.round((r.avg_revenue / best) * 100) : 0 }))
          .sort((a, b) => a.avg_revenue - b.avg_revenue)
        setNotEnough(null)
        setSlowDays(result)
        setSelectedDay(result[0].day)
      }
    } catch (e) { console.warn('[non-fatal]', e); setNotEnough(SLOW_DAY_NOT_ENOUGH_DATA) }
    setLoading(false)
  }, [business?.id])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (!chartRef.current || slowDays.length === 0) return
    const win = window as unknown as Record<string, unknown>
    function build() {
      if (!win.Chart) return
      const CJS = win.Chart as { new(el: HTMLCanvasElement, cfg: unknown): unknown }
      if (chartInstance.current) (chartInstance.current as { destroy(): void }).destroy()
      const sorted = [...slowDays].sort((a, b) => a.dow - b.dow)
      chartInstance.current = new CJS(chartRef.current!, {
        type: 'bar',
        data: {
          labels: sorted.map(d => d.day.slice(0, 3)),
          datasets: [{
            label: 'Avg Revenue',
            data: sorted.map(d => Math.round(d.avg_revenue)),
            backgroundColor: sorted.map(d => d.vs_best < 60 ? 'rgba(239,68,68,0.7)' : d.vs_best < 85 ? 'rgba(245,158,11,0.7)' : 'rgba(34,197,94,0.7)'),
            borderRadius: 6,
          }]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { ticks: { color: 'rgba(255,255,255,0.5)', font: { size: 11 } }, grid: { display: false } },
            y: { ticks: { color: 'rgba(255,255,255,0.55)', font: { size: 10 }, callback: (v: number) => '$' + Math.round(v) }, grid: { color: 'rgba(255,255,255,0.05)' } },
          }
        }
      })
    }
    if (win.Chart) { build() } else {
      const s = document.createElement('script')
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.js'
      s.onload = build
      document.head.appendChild(s)
    }
  }, [slowDays])

  async function generateIdeas() {
    if (!business?.id || !selectedDay) return
    setGenerating(true)
    try {
      const res = await fetch('/api/aria/slow-day', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ business_id: business.id, slow_day: selectedDay }),
      })
      const d = await res.json() as { ideas?: PromoIdea[]; baseline?: Baseline; insufficient_data?: boolean; message?: string; error?: string }
      if (d.insufficient_data) { setIdeas([]); setNotEnough(d.message ?? SLOW_DAY_NOT_ENOUGH_DATA); setIdeasNote(null) }
      else {
        setIdeas(d.ideas ?? [])
        setBaseline(d.baseline ?? null)
        setIdeasNote(!res.ok ? (d.error ? 'Aria could not draft ideas just now. Try again.' : null)
          : (d.ideas ?? []).length === 0 ? 'None of the drafted ideas could run with what this business has set up yet. Try again, or add customers and products first.' : null)
      }
    } catch (e) { console.warn('[non-fatal]', e); setIdeasNote('Aria could not draft ideas just now. Try again.') }
    setGenerating(false)
  }

  // FIX-ROUND-3A — the AI no longer runs on page load or on day selection. Drafting ideas is a model
  // call the owner asks for with the button below; it never fires on its own.
  function pickDay(day: string) {
    setSelectedDay(day)
    setIdeas([])
    setBaseline(null)
    setIdeasNote(null)
  }

  const worstDay = slowDays[0]
  const bestDay = slowDays[slowDays.length - 1]
  const gap = bestDay && worstDay ? bestDay.avg_revenue - worstDay.avg_revenue : 0

  return (
    <div style={{ minHeight: '100%', background: C.bg, color: C.text, fontFamily: "'Inter',sans-serif", padding: '24px 28px' }}>
      <AriaSays businessId={business?.id ?? null} page="slow-day" />
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 4 }}>Slow Day Filler</h1>
        <p style={{ fontSize: 13, color: C.muted }}>AI-generated promotions to boost your quietest days.</p>
      </div>

      {loading ? (
        <div style={{ color: C.muted, textAlign: 'center', padding: '60px 0' }}>Analysing your sales patterns...</div>
      ) : notEnough ? (
        <div style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: '28px 20px', textAlign: 'center' }}>
          <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 8 }}>No slow day to show yet</div>
          <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.6, maxWidth: 460, margin: '0 auto 14px' }}>{notEnough}</p>
          <a href="/pos" style={{ fontSize: 12, fontWeight: 600, color: '#7FB897', textDecoration: 'none' }}>Go to the register →</a>
        </div>
      ) : (
        <>

          <div style={{ position: 'relative', height: 200, background: 'rgba(255,255,255,0.03)', borderRadius: 12, border: '1px solid rgba(255,255,255,0.07)', padding: '16px', marginBottom: 20 }}>
            <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>Average revenue by day</p>
            <canvas ref={chartRef} role="img" aria-label="Bar chart of average revenue by day of week" />
          </div>
          <div className="m-stat-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 12, marginBottom: 24 }}>
            {[
              { label: 'Slowest day', value: worstDay?.day ?? '—', sub: worstDay ? 'A$' + Math.round(worstDay.avg_revenue) + ' avg' : '', color: C.red },
              { label: 'Busiest day', value: bestDay?.day ?? '—', sub: bestDay ? 'A$' + Math.round(bestDay.avg_revenue) + ' avg' : '', color: C.green },
              { label: 'Revenue gap', value: 'A$' + Math.round(gap), sub: 'busiest vs slowest, avg per day', color: C.amber },
            ].map(s => (
              <div key={s.label} style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: '16px 20px' }}>
                <div style={{ fontSize: 11, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>{s.label}</div>
                <div style={{ fontSize: 'clamp(18px, 5vw, 26px)', fontWeight: 700, color: s.color }}>{s.value}</div>
                <div style={{ fontSize: 11, color: C.dim, marginTop: 4 }}>{s.sub}</div>
              </div>
            ))}
          </div>

          <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 20 }}>
            {/* Day selector */}
            <div>
              <p style={{ fontSize: 11, color: C.dim, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>Select a day to boost</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {slowDays.map(d => {
                  const isSelected = selectedDay === d.day
                  const barW = d.vs_best
                  return (
                    <button key={d.day} onClick={() => pickDay(d.day)}
                      style={{ background: isSelected ? 'rgba(127,184,151,0.12)' : C.card, border: '1px solid ' + (isSelected ? 'rgba(127,184,151,0.4)' : C.border), borderRadius: 10, padding: '12px 14px', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <span style={{ fontSize: 13, fontWeight: 600, color: isSelected ? C.violet : C.text }}>{d.day}</span>
                        <span style={{ fontSize: 11, color: C.muted }}>A${Math.round(d.avg_revenue)}</span>
                      </div>
                      <div style={{ height: 4, background: 'rgba(255,255,255,0.06)', borderRadius: 2 }}>
                        <div style={{ height: 4, width: barW + '%', background: isSelected ? C.violet : (barW < 50 ? C.red : C.green), borderRadius: 2, transition: 'width 0.3s' }} />
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Promo ideas */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <p style={{ fontSize: 11, color: C.dim, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  AI Promo Ideas for {selectedDay}
                </p>
                <button onClick={generateIdeas} disabled={generating}
                  style={{ padding: '6px 14px', borderRadius: 8, border: '1px solid ' + C.border, background: 'transparent', color: C.muted, fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', opacity: generating ? 0.5 : 1 }}>
                  {generating ? '✨ Drafting...' : ideas.length ? '↻ Draft again' : '✨ Draft promo ideas'}
                </button>
              </div>

              {generating ? (
                <div style={{ color: C.muted, textAlign: 'center', padding: '40px 0' }}>
                  <div style={{ fontSize: 24, marginBottom: 8 }}>✨</div>
                  Aria is crafting promotions for {selectedDay}...
                </div>
              ) : ideas.length === 0 ? (
                <div style={{ color: C.muted, textAlign: 'center', padding: '40px 0', fontSize: 13 }}>{ideasNote ?? 'Tap “Draft promo ideas” and Aria will suggest offers for ' + (selectedDay ?? 'this day') + ' using only what your business has set up.'}</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {baseline && (
                    <p style={{ fontSize: 11, color: C.dim, lineHeight: 1.5 }}>
                      {baseline.slow_day} averages A${baseline.slow_day_avg.toFixed(2)} against A${baseline.overall_daily_avg.toFixed(2)} on an average trading day. How much a promotion would add is unknown until you have run one.
                    </p>
                  )}
                  {ideas.map((idea, i) => (
                    <div key={i} style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: '16px 18px' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                            <span style={{ fontSize: 18 }}>{CHANNEL_ICONS[idea.channel] ?? '🎯'}</span>
                            <span style={{ fontSize: 14, fontWeight: 700, color: C.text }}>{idea.title}</span>
                          </div>
                          <p style={{ fontSize: 12, color: C.muted, lineHeight: 1.6 }}>{idea.description}</p>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div style={{ fontSize: 16, fontWeight: 700, color: C.amber }}>{idea.discount}</div>
                        </div>
                      </div>
                      <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 8, padding: '10px 12px', marginBottom: 10, borderLeft: '3px solid ' + C.violet }}>
                        <p style={{ fontSize: 11, color: C.muted, marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Message template</p>
                        <p style={{ fontSize: 12, color: C.text, lineHeight: 1.5 }}>{idea.message_template}</p>
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          onClick={() => { navigator.clipboard.writeText(idea.message_template); setSentMsg('Copied!'); setTimeout(() => setSentMsg(null), 2000) }}
                          style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid ' + C.border, background: 'transparent', color: C.muted, fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                          📋 Copy message
                        </button>
                        <a href="/dashboard/social"
                          style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid rgba(127,184,151,0.3)', background: 'rgba(127,184,151,0.1)', color: C.violet, fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'none', display: 'inline-block' }}>
                          📱 Post to social
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {sentMsg && (
                <div style={{ position: 'fixed', bottom: 24, right: 24, background: C.green, color: '#0E1611', padding: '10px 18px', borderRadius: 10, fontSize: 13, fontWeight: 600, zIndex: 9999 }}>
                  {sentMsg}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
