'use client'
import { useEffect, useRef } from 'react'

interface Props {
  businessId: string
}

export default function RevenueChart({ businessId }: Props) {
  const chartRef = useRef<HTMLCanvasElement>(null)
  const instanceRef = useRef<unknown>(null)

  useEffect(() => {
    if (!businessId || !chartRef.current) return
    async function load() {
      // FIX-SWEEP-A P12 — the 7 VENUE days ending today, from the reports route: revenue-rail
      // statuses (completed, net of refunds — was `!== 'voided'`, which counted drafts and open
      // tabs) grouped by the venue's calendar day (was the UTC day), zero-filled by the server.
      const res = await fetch('/api/pos/reports?days=7')
      const data = await res.json() as { daily?: Array<{ date: string; revenue: number }> }
      const series = data.daily ?? []

      const days: string[] = []
      const values: number[] = []
      for (const d of series) {
        days.push(new Date(d.date + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric' }))
        values.push(Math.round(Number(d.revenue ?? 0)))
      }

      const win = window as unknown as Record<string, unknown>
      function build() {
        if (!win.Chart || !chartRef.current) return
        const CJS = win.Chart as { new(el: HTMLCanvasElement, cfg: unknown): unknown }
        if (instanceRef.current) (instanceRef.current as { destroy(): void }).destroy()
        instanceRef.current = new CJS(chartRef.current, {
          type: 'bar',
          data: {
            labels: days,
            datasets: [{
              label: 'Revenue',
              data: values,
              backgroundColor: 'rgba(29,158,117,0.7)',
              borderRadius: 6,
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
              x: { ticks: { color: 'rgba(255,255,255,0.55)', font: { size: 10 } }, grid: { display: false } },
              y: { ticks: { color: 'rgba(255,255,255,0.5)', font: { size: 10 }, callback: (v: number) => '$' + Math.round(v) }, grid: { color: 'rgba(255,255,255,0.05)' } },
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
    }
    load()
  }, [businessId])

  return (
    <div style={{ background: 'rgba(29,158,117,0.05)', borderRadius: 16, border: '1px solid rgba(29,158,117,0.2)', padding: '20px', marginTop: 16 }}>
      <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 12 }}>Last 7 days revenue</p>
      <div style={{ position: 'relative', height: 180 }}>
        <canvas ref={chartRef} role="img" aria-label="Bar chart of daily revenue for the last 7 days" />
      </div>
    </div>
  )
}
