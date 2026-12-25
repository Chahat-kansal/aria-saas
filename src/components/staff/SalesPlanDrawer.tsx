'use client'
/**
 * TEAM-7 (bar 2) — the plan beside the roster being built: hours needed and a wage target for each day, with the hours and wages on screen now
 * against them. Read once the card is in sight, so opening the roster costs nothing extra.
 */
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRead } from '@/lib/query/use-read'
import type { PricedDay } from '@/lib/staff/roster-price'
import { dollars, liveDay, perHourWords, wagesNow, type PlanDay, type SalesPlan } from '@/lib/staff/sales-plan'
import { weekDatesFrom } from '@/lib/staff/schedule-week'

const muted = 'var(--text-secondary, #A8B5A8)', amber = 'var(--team-warn, #F2C078)'
const day = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })
export default function SalesPlanDrawer({ week, site, shifts, priced }: { week: string; site: string | null; shifts: Array<{ start_time: string; hours: number; absent?: unknown }>; /** null = not priced for this person, or not yet. */ priced: PricedDay[] | null }) {
  const box = useRef<HTMLElement>(null), [seen, setSeen] = useState(false)
  useEffect(() => { const el = box.current; if (!el || seen) return; if (typeof IntersectionObserver === 'undefined') { setSeen(true); return } const o = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) setSeen(true) }); o.observe(el); return () => o.disconnect() }, [seen])
  const { data: p, error } = useRead<SalesPlan>(seen ? `/api/staff/sales-plan?week=${week}${site ? `&outlet_id=${site}` : ''}` : null, { what: 'the sales plan', quiet: true })
  const plan = p?.week === week ? p : null, money = plan ? plan.money : priced !== null
  // The hours on screen are known at once; what they are measured against follows when the plan has been read.
  const days: Array<Pick<PlanDay, 'date' | 'holiday' | 'forecast' | 'source' | 'hours_needed' | 'needed_note' | 'target_cents'>> = plan?.days ?? weekDatesFrom(week).map(date => ({ date, holiday: null, forecast: null, source: null, hours_needed: null, needed_note: error ? 'unknown' : '…', target_cents: null }))
  // An edit is priced within a second. If no answer has come in five, the last figure is not left standing beside a roster it does not describe.
  const [gaveUp, setGaveUp] = useState(false)
  useEffect(() => { setGaveUp(false); const t = setTimeout(() => setGaveUp(true), 5000); return () => clearTimeout(t) }, [shifts, priced])
  const none = plan || error ? 'unknown' : '…'
  return (
    <section ref={box} aria-label="The sales plan for this week" style={{ borderRadius: 12, padding: 14, marginBottom: 12, minHeight: 60, background: 'var(--bg-surface, #1b1b22)', color: 'var(--text-primary, #E8EDE7)', border: '1px solid var(--divider, rgba(255,255,255,0.08))', fontSize: 14, lineHeight: 1.45 }}>
      <p style={{ margin: 0, display: 'flex', flexWrap: 'wrap', gap: '0 14px', alignItems: 'baseline' }}><b style={{ fontSize: 15 }}>Against the plan</b><Link href={`/dashboard/staff/plan?week=${week}`} style={{ color: 'inherit', padding: '6px 0' }}>Open the sales plan →</Link></p>
      {error && !plan && <p role="alert" style={{ margin: '6px 0 0', color: amber }}>The plan could not be read. The roster is not affected.</p>}
      <>
        <div style={{ overflowX: 'auto', marginTop: 8 }}><table style={{ borderCollapse: 'collapse', width: '100%', minWidth: money ? 560 : 320, fontVariantNumeric: 'tabular-nums' }}>
          <thead><tr>{['Day', ...(money ? ['Forecast'] : []), 'Hours needed', 'Hours rostered', ...(money ? ['Wage target', 'Wages now'] : [])].map((h, i) => <th key={h} style={{ textAlign: i ? 'right' : 'left', padding: '4px 8px', color: muted, fontWeight: 500, whiteSpace: 'nowrap' }}>{h}</th>)}</tr></thead>
          <tbody>{days.map(d => {
            const now = liveDay(shifts, money && shifts.length ? priced : null, d.date, gaveUp), cost = !money ? null : shifts.length ? now.cost_cents : 0
            const short = d.hours_needed !== null && now.hours < d.hours_needed - 0.05, over = cost !== null && d.target_cents !== null && cost > d.target_cents
            const td: React.CSSProperties = { textAlign: 'right', padding: '5px 8px', borderTop: '1px solid var(--divider, rgba(255,255,255,0.07))', whiteSpace: 'nowrap' }
            return <tr key={d.date} data-testid="plan-day" data-day={d.date}>
              <td style={{ ...td, textAlign: 'left', fontWeight: 600 }}>{day(d.date)}{d.holiday && <span style={{ color: muted, fontWeight: 400 }} title={d.holiday}> holiday</span>}</td>
              {money && <td style={td}>{d.forecast === null ? none : dollars(d.forecast)}{d.source === 'typed' && <span style={{ color: muted }}> typed</span>}</td>}
              <td style={td} data-testid="plan-hours-needed" data-value={d.hours_needed ?? 'unknown'}>{d.hours_needed?.toFixed(1) ?? d.needed_note ?? 'unknown'}</td>
              <td style={td} data-testid="plan-hours-rostered" data-value={now.hours}>{now.hours.toFixed(1)}{short && <span style={{ color: amber }}> {(d.hours_needed! - now.hours).toFixed(1)} short</span>}</td>
              {money && <><td style={td} data-testid="plan-wage-target" data-value={d.target_cents === null ? 'unknown' : (d.target_cents / 100).toFixed(2)}>{d.target_cents === null ? none : dollars(d.target_cents / 100)}</td>
                <td style={{ ...td, color: over ? amber : undefined }} data-testid="plan-cost-rostered" data-value={cost === null ? 'unknown' : (cost / 100).toFixed(2)}>{shifts.length ? wagesNow(now, priced !== null, gaveUp) : dollars(0)}{over && ' over'}</td></>}
            </tr>
          })}</tbody></table></div>
        {plan?.per_hour && <p style={{ margin: '8px 0 0', color: muted }}>{perHourWords(plan.per_hour, plan.target_pct)}</p>}
        {plan?.money && <TargetNote plan={plan} />}
      </>
    </section>
  )
}
/** Where the wage target comes from, in one line, so a figure nobody typed is never taken for the owner's own. */
export function TargetNote({ plan }: { plan: Pick<SalesPlan, 'target_pct' | 'avg_hour_cents'> }) {
  return <p style={{ margin: '8px 0 0', fontSize: 14, lineHeight: 1.45, color: muted }}>{plan.target_pct !== null ? `Wage target: ${plan.target_pct}% of the forecast, as you set it.`
    : plan.avg_hour_cents !== null ? `No wage target is set. Until one is, it is the hours needed at your team’s average pay ($${(plan.avg_hour_cents / 100).toFixed(2)} an hour, before weekend and holiday rates).` : 'No wage target is set, and nobody has a pay rate on file, so it is unknown.'}</p>
}
