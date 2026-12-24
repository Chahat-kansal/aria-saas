'use client'
import { saveFetch } from '@/lib/api/save-fetch'
import { shareRequest, forgetRunning } from '@/lib/api/share-request'
import React, { useEffect, useState, useCallback } from 'react'
import { reportBrowserExport } from '@/lib/security/export-beacon'
import Link from 'next/link'
import { ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import type { StaffMember } from '@/types/staff'
import { NeedsYou } from '@/components/staff/NeedsYou'
import { publishedWords } from '@/lib/staff/published-words'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { apiFetch } from '@/lib/api/client'
import { JoinCreditPanel } from '@/components/loyalty/JoinCreditPanel'
import { useRouter } from 'next/navigation'
import { AriaSays } from '@/components/dashboard/AriaSays'
import { tabFromQuery } from '@/lib/ui/query-tab'
import { formatAuDate, addDaysYmd } from '@/lib/date-au'
import { clockInOptions, type PickerOption } from '@/lib/staff/clock-in-picker'
import { templateShifts, usableShifts } from '@/lib/staff/roster-shape'
import { localWallClock } from '@/lib/staff/award-pay'
import type { RosterInputs } from '@/lib/staff/scheduler-load'
import type { ShiftEntry } from '@/lib/staff/roster'
import { venueMonday, venueToday, weekDatesFrom, shiftWeek, venueDayWindow } from '@/lib/staff/schedule-week'

const G = '#7FB897', G2 = '#1D9E75'
const card: React.CSSProperties = { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 10, padding: 16 }
const tabBtnStyle = (a: boolean): React.CSSProperties => ({ padding: '6px 16px', borderRadius: 7, border: `1px solid ${a ? 'rgba(127,184,151,0.4)' : 'rgba(255,255,255,0.08)'}`, background: a ? 'rgba(127,184,151,0.1)' : 'transparent', color: a ? G : 'rgba(255,255,255,0.5)', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' })
const smBtn = (c = G2): React.CSSProperties => ({ padding: '4px 12px', borderRadius: 6, border: `1px solid ${c}44`, background: `${c}15`, color: c, fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' })
const inp: React.CSSProperties = { padding: '6px 10px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 6, color: '#e8ede7', fontSize: 12, fontFamily: 'inherit' }

type Tab = 'schedule' | 'timesheets' | 'performance' | 'leave' | 'team'

interface MR extends StaffMember {
  staff_member_skills?: Array<{ staff_skills: { name: string; color: string } | null }>
}
interface TS { id: string; staff_name: string; clock_in: string; clock_out: string | null; total_minutes: number | null; pay_rate_cents?: number; approved: boolean; status: string }
interface Shift { id: string; staff_name: string | null; shift_date: string; start_time: string; end_time: string; role: string; ai_generated: boolean }
interface LR { id: string; staff_name: string | null; leave_type: string; start_date: string; end_date: string; notes: string | null; status: string }
interface FD { day: string; date: string; /** null = no recent sales for that weekday */ predicted_revenue: number | null; recommended_staff: number }
interface PerfRow { name: string; revenue: number; count: number; hours: number }
interface RosterShift { staff_id: string; staff_name: string; date: string; start_time: string; end_time: string; break_minutes?: number; role?: string; hours?: number; cost_cents?: number }
interface Roster { id: string; week_starting: string; status: string; shifts: RosterShift[]; total_hours: number; total_cost_cents: number; aria_reasoning?: string }

const COLORS = ['#6366f1','#10b981','#f59e0b','#ef4444','#8b5cf6','#06b6d4']
const ini = (n: string) => n.split(' ').map(x => x[0]).join('').toUpperCase().slice(0, 2)
const avatarBg = (n: string) => COLORS[(n.charCodeAt(0) ?? 0) % COLORS.length]
const fmtTime = (ts: string) => ts?.includes('T') ? ts.slice(11, 16) : (ts?.slice(0, 5) ?? '--:--')
/** staff_shifts times are instants: show them on the venue's clock. */
const venueTime = (ts: string, tz: string | null) => ts ? localWallClock(ts, tz ?? 'Australia/Melbourne').slice(11, 16) : '--:--'
const fmtHrs = (m: number | null) => m == null ? '—' : `${Math.floor(m / 60)}h ${m % 60}m`
// FIX-ROUND-5 P2 — weeks and days are the VENUE's, not the device's and not UTC (see lib/staff/schedule-week.ts).
// The old monOfWeek() rendered local midnight as a UTC date, so on an Australian phone the week ran Sun–Sat.
// `businesses.timezone` arrives on the provider's row (it selects *); null → Melbourne, the rail's default.
function useVenueTz(): string | null {
  const { business } = useBusinessContext()
  return (business as unknown as { timezone?: string | null } | null)?.timezone ?? null
}
const q = (w: { from: string; to: string }) => `from=${encodeURIComponent(w.from)}&to=${encodeURIComponent(w.to)}`

// SPEED-1 — the ON SHIFT strip and the clock widget both show today's sessions and poll on the same 30 s
// beat, so they share one request. A clock-in/out calls forgetRunning first, so neither joins an older read.
const TODAY_SHEETS = 'staff-today-sheets:'
const todaySheets = (day: string, tz: string | null) => {
  const url = `/api/pos/timesheets?${q(venueDayWindow(day, day, tz))}`
  return shareRequest(TODAY_SHEETS + url, () => apiFetch<{ sessions?: TS[] }>(url))
}

function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  return <div style={{ width: size, height: size, borderRadius: '50%', background: avatarBg(name), display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.36, fontWeight: 700, color: '#fff', flexShrink: 0 }}>{ini(name)}</div>
}

function LiveWidget({ bid }: { bid: string }) {
  const [active, setActive] = useState<TS[]>([])
  const tz = useVenueTz()
  useEffect(() => {
    if (!bid) return
    const load = () => { const t = venueToday(tz); todaySheets(t, tz).then(d => setActive((d.sessions ?? []).filter((s: TS) => !s.clock_out))).catch(() => {}) }
    // STAFF-FIX-2 — the ON SHIFT strip polled every 2 minutes and never heard about a clock-in on the same
    // page, so it said "No staff currently clocked in" beside someone who just clocked in. It now refreshes
    // the moment the clock widget changes anything, and every 30 s.
    const onChange = () => load()
    window.addEventListener('aria:clock-changed', onChange)
    load(); const iv = setInterval(load, 30000)
    return () => { clearInterval(iv); window.removeEventListener('aria:clock-changed', onChange) }
  }, [bid, tz])
  return (
    <div style={{ background: 'rgba(29,158,117,0.05)', border: '1px solid rgba(29,158,117,0.15)', borderRadius: 10, padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
      <span style={{ fontSize: 11, color: G, fontWeight: 700, letterSpacing: '0.06em' }}>ON SHIFT</span>
      {active.length === 0
        ? <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)' }}>No staff currently clocked in</span>
        : active.map(t => { const m = Math.floor((Date.now() - new Date(t.clock_in).getTime()) / 60000); return (<div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Avatar name={t.staff_name} size={24} /><span style={{ fontSize: 12 }}>{t.staff_name}</span><span style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)' }}>{Math.floor(m / 60)}h {m % 60}m</span></div>) })}
    </div>
  )
}

function ClockWidget({ bid }: { bid: string }) {
  const [name, setName] = useState<string>(() => (typeof window !== 'undefined' ? localStorage.getItem('aria-clock-name') ?? '' : ''))
  const [active, setActive] = useState<{ id: string; clock_in: string } | null>(null)
  const [working, setWorking] = useState(false)
  const [msg, setMsg] = useState('')
  const [todayMins, setTodayMins] = useState(0)
  // FIX-ROUND-4B — pick from the active staff list instead of typing a name. `null` = list could not
  // be loaded → the free-text box stays as the fallback (nothing a manager could do before is lost).
  const [options, setOptions] = useState<PickerOption[] | null>(null)
  const tz = useVenueTz()
  useEffect(() => {
    if (!bid) return
    let cancelled = false
    fetch('/api/staff/members?status=active')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then(d => { if (!cancelled) setOptions(clockInOptions(d.members ?? [])) })
      .catch(() => { if (!cancelled) setOptions(null) })
    return () => { cancelled = true }
  }, [bid])

  const load = useCallback(async () => {
    if (!bid || !name.trim()) return
    const today = venueToday(tz)
    const r = await todaySheets(today, tz).catch(() => ({ sessions: [] as TS[] }))
    const mine = ((r.sessions ?? []) as TS[]).filter(s => (s.staff_name ?? '').toLowerCase() === name.trim().toLowerCase())
    const open = mine.find(s => !s.clock_out)
    setActive(open ? { id: open.id, clock_in: open.clock_in } : null)
    const completed = mine.filter(s => s.clock_out)
    let mins = completed.reduce((sum, s) => sum + (s.total_minutes ?? 0), 0)
    if (open) mins += Math.floor((Date.now() - new Date(open.clock_in).getTime()) / 60000)
    setTodayMins(mins)
  }, [bid, name, tz])

  useEffect(() => { load(); const id = setInterval(load, 30000); return () => clearInterval(id) }, [load])

  async function clockIn() {
    if (!name.trim()) { setMsg('Enter your name first'); return }
    if (typeof window !== 'undefined') localStorage.setItem('aria-clock-name', name.trim())
    setWorking(true); setMsg('')
    const r = await fetch('/api/pos/timesheets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_name: name.trim() }) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) setMsg(d.error ?? 'Could not clock in')
    else { setMsg('Clocked in'); setTimeout(() => setMsg(''), 1800) }
    setWorking(false); forgetRunning(TODAY_SHEETS); load()
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('aria:clock-changed'))
  }
  async function clockOut() {
    if (!active) return
    setWorking(true); setMsg('')
    const r = await fetch('/api/pos/timesheets', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: active.id }) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) setMsg(d.error ?? 'Could not clock out')
    else { setMsg('Clocked out'); setTimeout(() => setMsg(''), 1800) }
    setWorking(false); forgetRunning(TODAY_SHEETS); load()
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('aria:clock-changed'))
  }

  return (
    <div style={{ background: active ? 'rgba(127,184,151,0.06)' : 'rgba(255,255,255,0.02)', border: '1px solid ' + (active ? 'rgba(127,184,151,0.25)' : 'rgba(255,255,255,0.06)'), borderRadius: 10, padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
      <span style={{ fontSize: 11, color: active ? G : 'rgba(255,255,255,0.55)', fontWeight: 700, letterSpacing: '0.06em' }}>{active ? 'CLOCKED IN' : 'CLOCK IN/OUT'}</span>
      {options && options.length > 0 ? (
        <select value={options.some(o => o.value === name.trim()) ? name.trim() : ''} onChange={e => setName(e.target.value)}
          aria-label="Who is clocking in"
          style={{ ...inp, background: '#1a2420', width: 200, maxWidth: '100%', height: 30, padding: '4px 8px' }}>
          <option value="" style={{ background: '#1a2420' }}>Choose staff member…</option>
          {options.map(o => <option key={o.value} value={o.value} style={{ background: '#1a2420' }}>{o.label}</option>)}
        </select>
      ) : options && options.length === 0 ? (
        <Link href="/dashboard/staff/new" style={{ fontSize: 12, color: G }}>Add a staff member to clock in →</Link>
      ) : (
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Your name"
          style={{ ...inp, width: 160, height: 28, padding: '4px 10px' }} />
      )}
      {active ? (
        <button onClick={clockOut} disabled={working} style={{ ...smBtn('#ef4444'), opacity: working ? 0.5 : 1 }}>
          {working ? '…' : 'Clock out'}
        </button>
      ) : (
        <button onClick={clockIn} disabled={working || !name.trim() || (options !== null && !options.some(o => o.value === name.trim()))} style={{ ...smBtn(G2), opacity: (working || !name.trim() || (options !== null && !options.some(o => o.value === name.trim()))) ? 0.5 : 1 }}>
          {working ? '…' : 'Clock in'}
        </button>
      )}
      {todayMins > 0 && (
        <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)' }}>Today: <strong style={{ color: '#e8ede7' }}>{Math.floor(todayMins / 60)}h {todayMins % 60}m</strong></span>
      )}
      {msg && <span style={{ fontSize: 11, color: msg.includes('not') || msg.includes('Could') ? '#ef4444' : G }}>{msg}</span>}
    </div>
  )
}

function LabourMetrics({ bid }: { bid: string }) {
  // FIX-ROUND-7 P3 (phone audit 5, U5) — "Labour cost (wk) $0 · Revenue (wk) $0" with no shifts and no
  // sales, while Shift reports showed "—" for the same thing. A figure with nothing behind it (no closed
  // shift / no sale this week, or the read failed) renders "—", never $0.
  const [d, setD] = useState({ labour: 0, revenue: 0, hours: 0, shifts: 0, unpriced: 0, sales: 0, loaded: false })
  const tz = useVenueTz()
  useEffect(() => {
    if (!bid) return
    const mon = venueMonday(tz); const w = venueDayWindow(mon, weekDatesFrom(mon)[6], tz)
    Promise.all([
      fetch(`/api/pos/timesheets?${q(w)}`).then(r => r.json()),
      fetch(`/api/pos/sales?business_id=${bid}&since=${encodeURIComponent(w.from)}&limit=1000`).then(r => r.json()),
    ]).then(([ts, sl]) => {
      const done: TS[] = (ts.sessions ?? []).filter((s: TS) => s.clock_out)
      const labour = done.reduce((s, t) => s + ((t.total_minutes ?? 0) / 60) * ((t.pay_rate_cents ?? 0) / 100), 0)
      const unpriced = done.filter(t => !((t.pay_rate_cents ?? 0) > 0)).length // was priced at a guessed $25/h
      const hours = done.reduce((s, t) => s + (t.total_minutes ?? 0) / 60, 0)
      const revenue = (sl.sales ?? []).reduce((s: number, x: Record<string, unknown>) => s + Number(x.total_amount ?? 0), 0)
      setD({ labour, revenue, hours, shifts: done.length, unpriced, sales: (sl.sales ?? []).length, loaded: true })
    }).catch(() => {})
  }, [bid, tz])
  const ratio = d.revenue > 0 && d.unpriced === 0 ? (d.labour / d.revenue) * 100 : 0
  const rc = ratio < 30 ? '#10b981' : ratio < 40 ? '#f59e0b' : '#ef4444'
  const metrics: [string, string, string][] = [['Labour cost (wk)', d.loaded && d.shifts > d.unpriced ? `$${d.labour.toFixed(0)}` : '—', G], ['Revenue (wk)', d.loaded && d.sales > 0 ? `$${d.revenue.toFixed(0)}` : '—', G], ['Hours worked', d.loaded && d.shifts > 0 ? `${d.hours.toFixed(1)}h` : '—', G], ['Labour ratio', d.revenue > 0 && d.unpriced === 0 ? `${ratio.toFixed(1)}%` : '—', d.revenue > 0 && d.unpriced === 0 ? rc : 'rgba(255,255,255,0.55)']] // FIX-HONESTY-1 — no revenue → no ratio (was 0.0%, green)
  return (
    <div className="m-stat-row" style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
      {metrics.map(([label, val, color]) => (
        <div key={label} style={{ flex: 1, minWidth: 110, ...card, padding: '12px 14px' }}>
          <p style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</p>
          <p style={{ fontSize: 18, fontWeight: 700, color }}>{val}</p>
          {label === 'Labour cost (wk)' && d.unpriced > 0 && <p style={{ fontSize: 10, color: '#f59e0b' }}>{d.unpriced} shift{d.unpriced === 1 ? '' : 's'} with no pay rate not counted</p>}
          {label === 'Labour ratio' && <p style={{ fontSize: 9, color: 'rgba(255,255,255,0.5)' }}>Benchmark 25–35%</p>}
        </div>
      ))}
    </div>
  )
}

/** The week's published or draft shifts for today, next to who has clocked in. */
function RosteredToday() {
  const tz = useVenueTz()
  const [d, setD] = useState<{ shifts: ShiftEntry[]; published: boolean } | 'failed' | null>(null)
  useEffect(() => {
    let gone = false
    const today = venueToday(tz)
    fetch(`/api/staff/roster?week_start=${venueMonday(tz)}`).then(r => (r.ok ? r.json() : Promise.reject(new Error())))
      .then(j => { if (!gone) setD({ published: j.roster?.published === true || j.roster?.status === 'published', shifts: usableShifts(j.shifts, tz).shifts.filter(s => s.start_time.slice(0, 10) === today).sort((a, b) => a.start_time.localeCompare(b.start_time)) }) })
      .catch(() => { if (!gone) setD('failed') })
    return () => { gone = true }
  }, [tz])
  return (
    <section style={{ ...card, marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Rostered today</h2>
        <Link href="/dashboard/staff/roster" style={{ color: G, fontSize: 14.5, fontWeight: 600, padding: '12px 0' }}>Open roster</Link>
      </div>
      {d === null ? <div aria-busy="true" style={{ height: 40 }} />
        : d === 'failed' ? <p style={{ fontSize: 14, margin: 0 }}>Today&apos;s roster could not be loaded. Reload the page.</p>
        : d.shifts.length === 0 ? <p style={{ fontSize: 14, margin: 0, color: 'rgba(255,255,255,0.6)' }}>Nobody is rostered today.</p>
        : <>{d.shifts.map(s => <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 15, padding: '7px 0', borderTop: '1px solid rgba(255,255,255,0.06)' }}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{s.staff_name}{s.declined_at ? <span style={{ color: '#f59e0b' }}> (can&apos;t work it)</span> : null}</span><span style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>{s.start_time.slice(11, 16)} to {s.end_time.slice(11, 16)}</span></div>)}
          {!d.published && <p style={{ fontSize: 14, margin: '6px 0 0', color: '#f59e0b' }}>This week is still a draft, so staff can&apos;t see it yet.</p>}</>}
    </section>
  )
}

/** TEAM-4 — old links (/dashboard/staff?tab=leave) open the page that tab became. */
const TAB_PAGES: Record<string, string> = { schedule: '/roster', timesheets: '/timesheets', performance: '/performance', leave: '/leave', team: '/people' }

export default function StaffPage() {
  const { business } = useBusinessContext()
  const router = useRouter()
  const bid = business?.id ?? ''
  useEffect(() => {
    const to = TAB_PAGES[new URLSearchParams(window.location.search).get('tab') ?? '']
    if (to) router.replace('/dashboard/staff' + to)
  }, [router])
  return (
    <div className="m-pad" style={{ padding: 24, maxWidth: 1000, color: '#e8ede7' }}>
      <AriaSays businessId={business?.id ?? null} page="staff" />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Today</h1>
        <Link href="/dashboard/staff/new" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 16px', borderRadius: 10, background: '#2D5240', color: '#fff', fontSize: 14.5, fontWeight: 600, textDecoration: 'none' }}>Add staff</Link>
      </div>
      {bid && <NeedsYou venue={business?.name ?? ''} />}
      {bid && <RosteredToday />}
      {bid && <LiveWidget bid={bid} />}
      {bid && <ClockWidget bid={bid} />}
      {bid && <LabourMetrics bid={bid} />}
    </div>
  )
}
