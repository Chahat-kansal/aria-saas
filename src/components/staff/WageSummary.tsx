'use client'
/**
 * The week by day: people, hours, and wages at award rates. TEAM-5 — the wages are the cost card's own (it prices the roster on screen), so the
 * two cannot disagree. This strip used to add up saved costs: a new shift counted as $0, and a manager who may not see pay read "$0.00".
 */
import type { RosterSummary } from '@/lib/staff/roster'
import type { PricedDay } from '@/lib/staff/roster-price'

const muted = 'var(--text-secondary, #A8B5A8)'
export default function WageSummary({ summary, weekDays, days }: { summary: RosterSummary; weekDays: string[]; /** null = not priced for this person, or not yet. */ days: PricedDay[] | null }) {
  const people = Object.keys(summary.by_staff).length
  return (
    <section aria-label="The week by day" style={{ borderRadius: 12, padding: 14, background: 'var(--team-up, rgba(255,255,255,0.04))', border: '1px solid var(--team-rule, rgba(255,255,255,0.08))' }}>
      <p style={{ margin: 0, fontSize: 15 }}><b>{summary.total_hours.toFixed(1)} hours</b> <span style={{ color: muted }}>across {people} {people === 1 ? 'person' : 'people'}</span></p>
      {summary.conflicts.map((c, i) => <p key={i} style={{ margin: '6px 0 0', fontSize: 14, color: 'var(--team-bad, #F6A5A0)' }}>{c.staff_name}: {c.shift1} overlaps {c.shift2}</p>)}
      <div style={{ overflowX: 'auto', marginTop: 10 }}><div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(74px, 1fr))', gap: 6, fontSize: 14, textAlign: 'center', lineHeight: 1.45 }}>
        {weekDays.map(day => {
          const d = summary.by_day[day], p = days?.find(x => x.date === day)
          return <div key={day}><div style={{ color: muted }}>{new Date(day + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' })}</div>
            {!d ? <div>none</div> : <><div style={{ fontWeight: 700 }}>{d.hours.toFixed(1)} h</div>
              {days && p && <div>{p.cost_cents !== null ? `$${(p.cost_cents / 100).toFixed(0)}` : 'unknown'}</div>}
              {p?.labour_pct != null && <div style={{ color: muted }} title="Wages as a share of forecast sales">{p.labour_pct}%</div>}</>}
          </div>
        })}
      </div></div>
      {days && <p style={{ margin: '8px 0 0', fontSize: 14, color: muted, lineHeight: 1.45 }}>Hours, wages at award rates, and wages as a share of forecast sales where there is a forecast.{days.some(x => x.cost_cents === null) ? ' Unknown means someone that day has no pay rate on file.' : ''}</p>}
    </section>
  )
}
