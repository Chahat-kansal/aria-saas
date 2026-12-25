'use client'
import { useRead, useReader } from '@/lib/query/use-read'
/**
 * TEAM-4 — the one place a roster is drafted. The Staff page had an "Auto-schedule" and a "Roster generator" beside this page's
 * own "Draft with Aria": three buttons on the same scheduler, with different settings. What each could do is here.
 */
import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import { templateShifts } from '@/lib/staff/roster-shape'
import type { RosterInputs } from '@/lib/staff/scheduler-load'
import type { ShiftEntry } from '@/lib/staff/roster'

const G = 'var(--team-accent, #7FB897)'
const card: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--team-line, rgba(127,127,127,.18))', borderRadius: 14, padding: 14 }
const big = (main = false): React.CSSProperties => ({ minHeight: 44, padding: '0 14px', borderRadius: 10, border: main ? 'none' : '1px solid var(--team-line, rgba(127,127,127,.35))', background: main ? 'var(--team-accent, #2D5240)' : 'transparent', color: main ? 'var(--team-on-accent, #fff)' : 'var(--text-primary, #E8EDE7)', fontSize: 14.5, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' })
export interface Holiday { date: string; name: string; rostered: boolean }
export interface ForecastDay { day: string; date: string; /** null = no recent sales for that weekday */ predicted_revenue: number | null; recommended_staff: number }
export interface DraftExtras { holidays: Holiday[]; forecast: ForecastDay[] }

const dayMonth = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const HOURS_LINK = '/dashboard/settings#trading-hours'

/** ROSTER-ONE — before the button: exactly what Generate will use, read from the same loader and scheduler. */
export function WhatWillBeUsed({ weekStart, refresh }: { weekStart: string; refresh: number }) {
  // M23 — read again when anything is saved: new hours, leave, a new person. The panel need not be reopened.
  const read = useRead<{ inputs: RosterInputs | null; reason?: string }>(`/api/aria/roster/inputs?week_start=${weekStart}`, { what: 'your hours and team', quiet: true }), again = read.reload
  useEffect(() => { if (refresh) void again() }, [refresh, again])
  const d = read.data ?? (read.error ? 'failed' as const : 'loading' as const)
  const box: React.CSSProperties = { background: 'var(--team-card, rgba(255,255,255,0.03))', border: '1px solid var(--team-rule, rgba(255,255,255,0.08))', borderRadius: 8, padding: '10px 12px', margin: '8px 0', fontSize: 12, lineHeight: 1.6, color: 'var(--team-ink, rgba(255,255,255,0.75))' }
  const change = <Link href={HOURS_LINK} style={{ color: G, display: 'inline-block', padding: '12px 0' }}>Change hours →</Link>
  if (d === 'loading') return <div style={box}>Checking your hours, team and leave…</div>
  if (d === 'failed') return <div style={box}>Your hours and team could not be loaded. Reload the page before you generate. {change}</div>
  if (!d.inputs) return <div style={box}>{d.reason}</div>
  const i = d.inputs
  const isOpen = (x: RosterInputs['days'][number]) => x.status === 'open' || x.status === 'holiday'
  const groups: Array<[string, string[]]> = []
  for (const x of i.days.filter(isOpen)) {
    const h = `${x.open}–${x.close}`
    const g = groups.find(y => y[0] === h)
    if (g) g[1].push(x.weekday.slice(0, 3)); else groups.push([h, [x.weekday.slice(0, 3)]])
  }
  const names = (st: string) => i.days.filter(x => x.status === st).map(x => x.weekday.slice(0, 3)).join(', ')
  const holidays = i.days.filter(x => x.holiday && x.status !== 'past')
  return (
    <div style={box}>
      <p style={{ margin: 0, fontWeight: 700, color: 'var(--text-primary, #e8ede7)' }}>What Aria will use for this week</p>
      <p style={{ margin: 0 }}><strong>Open:</strong> {groups.length ? groups.map(([h, ds]) => `${ds.join(', ')} ${h}`).join(' · ') : 'no days left this week'}</p>
      {names('closed') && <p style={{ margin: 0 }}><strong>Closed:</strong> {names('closed')}</p>}
      {names('unknown_hours') && <p style={{ margin: 0, color: 'var(--team-warn, #f59e0b)' }}><strong>No hours saved:</strong> {names('unknown_hours')}. Are you open? They stay empty until you say.</p>}
      {names('past') && <p style={{ margin: 0 }}><strong>Already started or over:</strong> {names('past')}. Nothing new goes there.</p>}
      <p style={{ margin: 0 }}><strong>Team:</strong> {i.staff.map(p => p.name + (p.limits.length ? ` (not ${p.limits.join(', ')})` : '')).join(', ')}</p>
      <p style={{ margin: 0 }}><strong>Leave:</strong> {i.leave.length ? i.leave.map(l => `${l.name} ${dayMonth(l.from)}${l.to === l.from ? '' : ' to ' + dayMonth(l.to)}${l.status === 'pending' ? ' (not approved yet)' : ''}`).join(' · ') : 'none this week'}</p>
      <p style={{ margin: 0 }}><strong>Public holidays:</strong> {holidays.length ? holidays.map(x => `${x.holiday} (${dayMonth(x.date)}), ${x.status === 'closed' ? 'closed' : 'empty unless you say you\'re open'}`).join(' · ') : 'none this week'}</p>
      <p style={{ margin: 0 }}><strong>Recent sales:</strong> {i.sales_weekdays.length ? `used for ${i.sales_weekdays.map(x => x.slice(0, 3)).join(', ')}` : 'none for these days, so opening hours only'}</p>
      {change}
    </div>
  )
}

export default function RosterDraftPanel({ weekStart, hasShifts, busy, extras, warn, onDraft, onUseOlder }: { /** TEAM-7 — what the draft would take the place of, said over the button instead of in the browser's own box. */ warn?: string | null; weekStart: string; hasShifts: boolean; busy: boolean; extras: DraftExtras | null; onDraft: (o: { min_cover: number; open_holidays: string[] }) => void; onUseOlder: (shifts: ShiftEntry[]) => void }) {
  const [minCover, setMinCover] = useState(2), [open, setOpen] = useState<string[]>([]), [refresh, setRefresh] = useState(0)
  const [older, setOlder] = useState<ShiftEntry[]>([]), read = useReader()
  // Back from Settings with new hours: check again.
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') setRefresh(n => n + 1) }
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [])
  // Drafts the old generator made live in another table and never showed on this page.
  useEffect(() => {
    let gone = false
    setOpen([]); setOlder([])
    read<{ rosters?: Array<{ week_starting: string; status: string; shifts: unknown }> }>('/api/aria/roster', { what: 'older drafts', quiet: true }).then(d => {
      const m = (d.rosters ?? []).find(x => x.week_starting === weekStart && x.status === 'draft')
      if (!gone && m) setOlder(templateShifts(m.shifts as never).shifts)
    }).catch(() => { /* only the offer of an old draft is missing */ })
    return () => { gone = true }
  }, [weekStart, read])
  const forecast = extras?.forecast ?? [], known = forecast.filter(f => f.predicted_revenue != null)
  const ask = (extras?.holidays ?? []).filter(h => !h.rostered && !open.includes(h.date))
  return (
    <div style={{ display: 'grid', gap: 12, maxWidth: 820 }}>
      <div style={card}>
        <WhatWillBeUsed weekStart={weekStart} refresh={refresh} />
        {warn && <p role="note" style={{ fontSize: 14.5, lineHeight: 1.45, margin: '0 0 10px', paddingLeft: 10, borderLeft: '3px solid var(--team-warn, #D9822B)' }}>{warn}</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <label style={{ fontSize: 14.5, display: 'flex', alignItems: 'center', gap: 8 }}>At least
            <select value={minCover} onChange={e => setMinCover(Number(e.target.value))} aria-label="Fewest people on at once" style={{ minHeight: 44, minWidth: 64, borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', background: 'var(--bg-elevated)', color: 'inherit', fontSize: 16, padding: '0 8px' }}>
              {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}
            </select>on at once</label>
          <button type="button" data-testid="roster-auto-confirm" disabled={busy} style={{ ...big(true), opacity: busy ? 0.6 : 1 }} onClick={() => onDraft({ min_cover: minCover, open_holidays: open })}>{busy ? 'Working it out…' : hasShifts ? 'Draft this week again' : 'Draft this week'}</button>
        </div>
        {ask.length > 0 && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>{ask.map(h => <button key={h.date} type="button" disabled={busy} style={big()} onClick={() => { const next = [...open, h.date]; setOpen(next); onDraft({ min_cover: minCover, open_holidays: next }) }}>We&apos;re open on {h.name}</button>)}</div>}
        {older.length > 0 && !hasShifts && <p style={{ fontSize: 14, margin: '12px 0 0' }}>There is an older draft for this week with {older.length} shifts. <button type="button" style={big()} onClick={() => onUseOlder(older)}>Put it on the roster</button></p>}
      </div>
      {forecast.length > 0 && known.length === 0 && (
        <p style={{ fontSize: 12, color: 'var(--team-quiet, rgba(255,255,255,0.5))' }}>There are no recent sales to forecast from, so there is no demand chart for this week.</p>
      )}
      {known.length > 0 && (
        <div style={card}>
          <p style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Demand forecast for this week</p>
          <p style={{ fontSize: 11, color: 'var(--team-quiet, rgba(255,255,255,0.55))', marginBottom: 12 }}>Based on last 4 weeks of sales data</p>
          <ResponsiveContainer width="100%" height={180}>
            <ComposedChart data={known}>
              <XAxis dataKey="day" tick={{ fill: 'var(--team-quiet, rgba(255,255,255,0.55))', fontSize: 10 }} tickFormatter={(d: string) => d.slice(0, 3)} axisLine={false} tickLine={false} />
              <YAxis yAxisId="l" tick={{ fill: 'var(--team-quiet, rgba(255,255,255,0.55))', fontSize: 9 }} axisLine={false} tickLine={false} tickFormatter={(v: number) => `$${v}`} />
              <YAxis yAxisId="r" orientation="right" tick={{ fill: G, fontSize: 9 }} axisLine={false} tickLine={false} domain={[0, 8]} />
              <Tooltip contentStyle={{ background: 'var(--team-up, #1a2620)', border: '1px solid var(--team-line, rgba(255,255,255,0.1))', fontSize: 11 }} />
              <Bar yAxisId="l" dataKey="predicted_revenue" fill="var(--team-bar, rgba(127,184,151,0.35))" radius={[3, 3, 0, 0]} name="Predicted Revenue ($)" />
              <Line yAxisId="r" dataKey="recommended_staff" stroke={G} strokeWidth={2} dot={{ r: 3, fill: G }} name="Most staff needed at once" />
            </ComposedChart>
          </ResponsiveContainer>
          <div style={{ marginTop: 8 }}>{known.map(f => <p key={f.day} style={{ fontSize: 11, color: 'var(--team-quiet, rgba(255,255,255,0.55))', margin: '2px 0' }}>{f.day}: ${f.predicted_revenue} predicted → {f.recommended_staff} staff at the busiest time</p>)}</div>
        </div>
      )}
    </div>
  )
}
