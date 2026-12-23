'use client'
/** TEAM-3 — one short line a day on what is moving the sales forecast. Shows nothing when nothing is. */
import { useEffect, useState } from 'react'
import type { DayOutlook } from '@/lib/staff/outlook'

const day = (d: string) => new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'))
export default function WeekOutlook({ weekStart }: { weekStart: string }) {
  const [days, setDays] = useState<DayOutlook[]>([])
  useEffect(() => { let on = true; setDays([]); fetch(`/api/staff/roster/outlook?week_start=${weekStart}`).then(async r => { if (on && r.ok) setDays(((await r.json()) as { days?: DayOutlook[] }).days ?? []) }).catch(() => {}); return () => { on = false } }, [weekStart])
  if (!days.length) return null
  return <details style={{ fontSize: 14.5, lineHeight: 1.5, color: 'var(--text-secondary, #A8B5A8)', padding: '4px 0' }}>
    <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer', color: 'var(--text-primary, #E8EDE7)' }}>What is moving the sales forecast this week</summary>
    {days.map(d => <p key={d.date} style={{ margin: '0 0 6px' }}><b style={{ color: 'var(--text-primary, #E8EDE7)' }}>{day(d.date)}</b>: {d.reasons.map(r => `${r.what} ${r.pct > 0 ? '+' : '−'}${Math.abs(r.pct)}%`).join(', ')}</p>)}
    <p style={{ margin: '0 0 6px' }}>These sizes are Aria&apos;s standing assumptions, not measured at your shop. The auto-built week does not use them: it goes by your own last 4 weeks of sales.</p>
  </details>
}
