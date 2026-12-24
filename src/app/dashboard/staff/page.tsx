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

type WeekRoster = { status: string; published: boolean; reasoning: string | null; shifts: ShiftEntry[]; note: string | null } | null
type Holiday = { date: string; name: string; rostered: boolean }
interface Suggestion { shifts: ShiftEntry[]; reasoning: string; warnings: string[]; holidays: Holiday[]; hours: number }
type AddForm = { date: string; staff_name: string; start_time: string; end_time: string; role: string }
const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// ROSTER-ONE — on a phone the seven 45px columns could not hold a name or a time, so days stack as rows and
// every button is a 44px target.
const SCHEDULE_CSS = `
.ws-strip{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;margin-bottom:20px}
.ws-btn{min-height:32px}
.ws-x{min-width:24px;min-height:24px}
.ws-cards{display:none}
@media (max-width:720px){
  .ws-strip{grid-template-columns:minmax(0,1fr)}
  .ws-day{min-height:0!important;display:grid;grid-template-columns:52px minmax(0,1fr);column-gap:8px;align-items:start}
  .ws-day>*{grid-column:2}
  .ws-day>.ws-date{grid-column:1;grid-row:1/span 40}
  .ws-name{font-size:13px!important}
  .ws-time{font-size:12px!important}
  .ws-btn{min-height:44px;min-width:44px}
  .ws-cards{display:block;margin-top:8px}
  .ws-table{display:none}
  .ws-x{min-width:44px;min-height:44px}
}`

function ShiftChip({ name, time, tone, children }: { name: string; time: string; tone: 'manual' | 'draft' | 'published' | 'suggested'; children?: React.ReactNode }) {
  const c = { manual: '#6366f1', draft: G, published: G2, suggested: '#f59e0b' }[tone]
  return (
    <div style={{ background: c + '14', borderLeft: `2px ${tone === 'suggested' ? 'dashed' : 'solid'} ${c}`, borderRadius: 4, padding: '3px 6px', marginBottom: 3, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, flexWrap: 'wrap', minWidth: 0 }}>
      <div style={{ minWidth: 0 }}>
        <p className="ws-name" style={{ fontSize: 10, fontWeight: 600, color: tone === 'suggested' ? '#f59e0b' : '#e8ede7', margin: 0, overflowWrap: 'anywhere' }}>{name}</p>
        <p className="ws-time" style={{ fontSize: 9, color: 'rgba(255,255,255,0.55)', margin: 0 }}>{time}</p>
      </div>
      {children}
    </div>
  )
}

function Notes({ items }: { items: string[] }) {
  if (!items.length) return null
  return <ul style={{ margin: '8px 0', paddingLeft: 18, fontSize: 12, color: '#f59e0b', lineHeight: 1.5 }}>{items.map(w => <li key={w}>{w}</li>)}</ul>
}

/** "Boxing Day: roster it?" — nothing on file says whether the venue opens, so the owner does. */
function HolidayButtons({ holidays, onOpen, disabled }: { holidays: Holiday[]; onOpen: (date: string) => void; disabled: boolean }) {
  const empty = holidays.filter(h => !h.rostered)
  if (!empty.length) return null
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0' }}>
      {empty.map(h => <button key={h.date} className="ws-btn" disabled={disabled} onClick={() => onOpen(h.date)} style={{ ...smBtn('#f59e0b'), fontSize: 12 }}>We&apos;re open on {h.name}</button>)}
    </div>
  )
}

const replaceQuestion = (d: { error?: string; exists?: { published?: boolean } }) =>
  `${d.error ?? 'This week already has a roster.'} Replace it with a new draft?${d.exists?.published ? ' Staff stop seeing this week until you publish again.' : ''}`

function ScheduleTab({ bid }: { bid: string }) {
  const tz = useVenueTz()
  const [ws, setWs] = useState(() => venueMonday(tz))
  const [shifts, setShifts] = useState<Shift[]>([])
  const [week, setWeek] = useState<WeekRoster>(null)
  const [forecast, setForecast] = useState<FD[]>([])
  const [suggested, setSuggested] = useState<Suggestion | null>(null)
  const [openHolidays, setOpenHolidays] = useState<string[]>([])
  const [minCover, setMinCover] = useState(2)
  const [aiLoading, setAiLoading] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [addForm, setAddForm] = useState<AddForm | null>(null)

  const weekDates = weekDatesFrom(ws)

  const load = useCallback(() => {
    fetch(`/api/pos/staff-shifts?from=${weekDates[0]}&to=${weekDates[6]}`).then(r => r.json()).then(d => setShifts(d.shifts ?? [])).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekDates[0], weekDates[6]])
  // ROSTER-ONE — the week's real roster: the one the roster page edits and staff see once it is published.
  const loadWeek = useCallback(async () => {
    try {
      const r = await fetch(`/api/staff/roster?week_start=${ws}`)
      const d = await r.json()
      if (!r.ok) throw new Error()
      setWeek(d.roster ? { status: d.roster.status ?? 'draft', published: d.roster.published === true || d.roster.status === 'published', reasoning: d.roster.aria_reasoning ?? null, shifts: usableShifts(d.shifts, tz).shifts, note: d.skipped_note ?? null } : null)
    } catch { setWeek(null); setErr('This week\'s roster could not be loaded. Reload the page.') }
  }, [ws, tz])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!bid) return; setSuggested(null); setOpenHolidays([]); setForecast([]); setMsg(''); setErr(''); setWeek(null); load(); loadWeek() }, [bid, ws])

  const navWeek = (n: number) => setWs(w => shiftWeek(w, n))

  async function autoSchedule(holidays = openHolidays) {
    setAiLoading(true); setMsg(''); setErr('')
    try {
      const r = await fetch('/api/aria/staff-schedule', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: bid, week_start: ws, min_cover: minCover, open_holidays: holidays }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || d.error) { setErr(d.error ?? 'Could not work out a schedule. Please try again.'); return }
      setForecast(d.forecast ?? [])
      setSuggested({ shifts: d.shifts ?? [], reasoning: d.reasoning ?? '', warnings: d.warnings ?? [], holidays: d.holidays ?? [], hours: Number(d.total_hours) || 0 })
      setMsg(d.shifts?.length ? 'Not saved yet. Check the days below, then save it as this week\'s draft.' : '')
    } catch { setErr('Could not work out a schedule. Please try again.') }
    finally { setAiLoading(false) }
  }

  async function confirmSchedule(replace = false): Promise<void> {
    if (!suggested) return
    setErr('')
    const r = await fetch('/api/staff/roster', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week_start: ws, shifts: suggested.shifts, status: 'draft', replace }) }).catch(() => null)
    const d = await r?.json().catch(() => ({})) ?? {}
    if (r?.status === 409 && !replace) { if (confirm(replaceQuestion(d))) return confirmSchedule(true); return }
    if (!r?.ok) { setErr(d.error ?? 'The schedule was not saved. Please try again.'); return }
    setSuggested(null); setMsg('Saved as this week\'s draft. Staff see it once you publish.'); loadWeek()
  }

  async function saveShift() {
    if (!addForm?.date || !addForm.start_time || !addForm.end_time || !addForm.staff_name) return
    const r = await fetch('/api/pos/staff-shifts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_name: addForm.staff_name, shift_date: addForm.date, start_time: addForm.start_time, end_time: addForm.end_time, role: addForm.role || 'staff' }) }).catch(() => null)
    if (!r?.ok) { const d = await r?.json().catch(() => ({})); setErr(d?.error ?? 'The shift was not saved. Please try again.'); return }
    setErr(''); setAddForm(null); load()
  }

  const byDate = weekDates.reduce((a, date) => { a[date] = shifts.filter(s => s.shift_date === date); return a }, {} as Record<string, Shift[]>)
  const onDate = (list: ShiftEntry[], date: string) => list.filter(s => s.start_time.slice(0, 10) === date).sort((a, b) => a.start_time.localeCompare(b.start_time))
  const known = forecast.filter(f => f.predicted_revenue != null)

  return (
    <div>
      <style>{SCHEDULE_CSS}</style>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
        <button className="ws-btn" onClick={() => navWeek(-1)} style={smBtn()}>‹ Prev</button>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{formatAuDate(weekDates[0])} – {formatAuDate(weekDates[6])}</span>
        <button className="ws-btn" onClick={() => navWeek(1)} style={smBtn()}>Next ›</button>
        <label style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', display: 'flex', alignItems: 'center', gap: 6 }}>
          At least
          <select className="ws-btn" value={minCover} onChange={e => setMinCover(Number(e.target.value))} aria-label="Fewest people on at once" style={{ ...inp, background: '#1a2420' }}>
            {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n} style={{ background: '#1a2420' }}>{n}</option>)}
          </select>
          on at once
        </label>
        <button className="ws-btn" onClick={() => autoSchedule()} disabled={aiLoading} style={{ ...smBtn(G2), padding: '6px 14px', fontSize: 12 }}>{aiLoading ? 'Working it out…' : '✦ Auto-schedule this week'}</button>
        {suggested && suggested.shifts.length > 0 && <>
          <button className="ws-btn" onClick={() => confirmSchedule()} style={{ ...smBtn(G), padding: '6px 14px', fontSize: 12 }}>Save {suggested.shifts.length} shifts as draft</button>
          <button className="ws-btn" onClick={() => { setSuggested(null); setMsg('') }} style={{ ...smBtn('#ef4444'), padding: '6px 14px', fontSize: 12 }}>Clear</button>
        </>}
      </div>
      {msg && <p role="status" style={{ fontSize: 12, color: G, marginBottom: 10 }}>{msg}</p>}
      {err && <p role="alert" style={{ fontSize: 12, color: '#ef4444', marginBottom: 10 }}>⚠ {err}</p>}
      {suggested && <div style={{ ...card, marginBottom: 14 }}>
        <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.75)', margin: 0, lineHeight: 1.5 }}>{suggested.reasoning}</p>
        <Notes items={suggested.warnings} />
        <HolidayButtons holidays={suggested.holidays} disabled={aiLoading} onOpen={date => { const next = [...openHolidays, date]; setOpenHolidays(next); autoSchedule(next) }} />
      </div>}
      {week?.note && <p style={{ fontSize: 12, color: '#f59e0b', marginBottom: 10 }}>{week.note}</p>}
      {!suggested && week && week.shifts.length > 0 && (
        <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', marginBottom: 10 }}>
          {week.published ? 'Published: staff can see this week.' : 'Draft: staff can\'t see this week yet.'} <Link href="/dashboard/staff/roster" style={{ color: G, display: 'inline-block', padding: '6px 0' }}>Edit shifts on the roster page →</Link>
        </p>
      )}
      <div className="ws-strip">
        {weekDates.map((date, i) => (
          <div key={date} className="ws-day" style={{ ...card, padding: 8, minHeight: 90, minWidth: 0 }}>
            <p className="ws-date" style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', margin: '0 0 4px' }}>{DAY_SHORT[i]}<br /><strong style={{ color: '#e8ede7', fontSize: 13 }}>{date.slice(8)}</strong></p>
            {(byDate[date] ?? []).map(s => (
              <ShiftChip key={s.id} name={s.staff_name ?? 'Open shift'} time={`${venueTime(s.start_time, tz)}–${venueTime(s.end_time, tz)}`} tone="manual">
                <button className="ws-x" aria-label={`Delete ${s.staff_name ?? 'this'} shift`} onClick={() => saveFetch(`/api/pos/staff-shifts?id=${s.id}`, { method: 'DELETE' }).then(load)} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.55)', cursor: 'pointer', fontSize: 11, padding: 0 }}>✕</button>
              </ShiftChip>
            ))}
            {!suggested && onDate(week?.shifts ?? [], date).map(s => <ShiftChip key={s.id} name={(s.declined_at ? "✗ can't: " : s.confirmed_by_staff ? '✓ ' : '') + s.staff_name} time={`${fmtTime(s.start_time)}–${fmtTime(s.end_time)}`} tone={week?.published ? 'published' : 'draft'} />)}
            {suggested && onDate(suggested.shifts, date).map(s => <ShiftChip key={s.id} name={s.staff_name} time={`${fmtTime(s.start_time)}–${fmtTime(s.end_time)}`} tone="suggested" />)}
            <button className="ws-btn" onClick={() => setAddForm({ date, staff_name: '', start_time: '09:00', end_time: '17:00', role: 'staff' })} style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', background: 'none', border: 'none', cursor: 'pointer', padding: 0, textAlign: 'left' }}>+ add</button>
          </div>
        ))}
      </div>
      {addForm && (
        <div style={{ ...card, marginBottom: 16 }}>
          <p style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>Add shift for {formatAuDate(addForm.date)}</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {(['staff_name:Name', 'start_time:Start (HH:MM)', 'end_time:End (HH:MM)', 'role:Role'] as const).map(f => {
              const [key, ...rest] = f.split(':')
              const label = rest.join(':')
              return <input key={key} className="ws-btn" aria-label={label} placeholder={label} value={(addForm as unknown as Record<string, string>)[key] ?? ''} onChange={e => setAddForm({ ...addForm, [key]: e.target.value })} style={{ ...inp, width: 130 }} />
            })}
            <button className="ws-btn" onClick={saveShift} style={smBtn(G2)}>Save</button>
            <button className="ws-btn" onClick={() => setAddForm(null)} style={smBtn()}>Cancel</button>
          </div>
        </div>
      )}
      <RosterBuilder bid={bid} weekStart={ws} forecast={forecast} week={week} minCover={minCover} onChanged={() => { setSuggested(null); setMsg(''); return loadWeek() }} />
      {forecast.length > 0 && known.length === 0 && (
        <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)' }}>There are no recent sales to forecast from, so there is no demand chart for this week.</p>
      )}
      {known.length > 0 && (
        <div style={{ ...card }}>
          <p style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Demand forecast for this week</p>
          <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginBottom: 12 }}>Based on last 4 weeks of sales data</p>
          <ResponsiveContainer width="100%" height={180}>
            <ComposedChart data={known}>
              <XAxis dataKey="day" tick={{ fill: 'rgba(255,255,255,0.55)', fontSize: 10 }} tickFormatter={(d: string) => d.slice(0, 3)} axisLine={false} tickLine={false} />
              <YAxis yAxisId="l" tick={{ fill: 'rgba(255,255,255,0.55)', fontSize: 9 }} axisLine={false} tickLine={false} tickFormatter={(v: number) => `$${v}`} />
              <YAxis yAxisId="r" orientation="right" tick={{ fill: G, fontSize: 9 }} axisLine={false} tickLine={false} domain={[0, 8]} />
              <Tooltip contentStyle={{ background: '#1a2620', border: '1px solid rgba(255,255,255,0.1)', fontSize: 11 }} />
              <Bar yAxisId="l" dataKey="predicted_revenue" fill="rgba(127,184,151,0.35)" radius={[3, 3, 0, 0]} name="Predicted Revenue ($)" />
              <Line yAxisId="r" dataKey="recommended_staff" stroke={G} strokeWidth={2} dot={{ r: 3, fill: G }} name="Most staff needed at once" />
            </ComposedChart>
          </ResponsiveContainer>
          <div style={{ marginTop: 8 }}>{known.map(f => <p key={f.day} style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', margin: '2px 0' }}>{f.day}: ${f.predicted_revenue} predicted → {f.recommended_staff} staff at the busiest time</p>)}</div>
        </div>
      )}
    </div>
  )
}

const dayMonth = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const HOURS_LINK = '/dashboard/settings#trading-hours'

/** ROSTER-ONE — before the button: exactly what Generate will use, read from the same loader and scheduler. */
function WhatWillBeUsed({ weekStart, refresh }: { weekStart: string; refresh: number }) {
  const [d, setD] = useState<{ inputs: RosterInputs | null; reason?: string } | 'loading' | 'failed'>('loading')
  useEffect(() => {
    let gone = false
    setD('loading')
    fetch(`/api/aria/roster/inputs?week_start=${weekStart}`).then(r => (r.ok ? r.json() : Promise.reject(new Error()))).then(x => { if (!gone) setD(x) }).catch(() => { if (!gone) setD('failed') })
    return () => { gone = true }
  }, [weekStart, refresh])
  const box: React.CSSProperties = { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 8, padding: '10px 12px', margin: '8px 0', fontSize: 12, lineHeight: 1.6, color: 'rgba(255,255,255,0.75)' }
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
      <p style={{ margin: 0, fontWeight: 700, color: '#e8ede7' }}>What Aria will use for this week</p>
      <p style={{ margin: 0 }}><strong>Open:</strong> {groups.length ? groups.map(([h, ds]) => `${ds.join(', ')} ${h}`).join(' · ') : 'no days left this week'}</p>
      {names('closed') && <p style={{ margin: 0 }}><strong>Closed:</strong> {names('closed')}</p>}
      {names('unknown_hours') && <p style={{ margin: 0, color: '#f59e0b' }}><strong>No hours saved:</strong> {names('unknown_hours')}. Are you open? They stay empty until you say.</p>}
      {names('past') && <p style={{ margin: 0 }}><strong>Already started or over:</strong> {names('past')}. Nothing new goes there.</p>}
      <p style={{ margin: 0 }}><strong>Team:</strong> {i.staff.map(p => p.name + (p.limits.length ? ` (not ${p.limits.join(', ')})` : '')).join(', ')}</p>
      <p style={{ margin: 0 }}><strong>Leave:</strong> {i.leave.length ? i.leave.map(l => `${l.name} ${dayMonth(l.from)}${l.to === l.from ? '' : ' to ' + dayMonth(l.to)}${l.status === 'pending' ? ' (not approved yet)' : ''}`).join(' · ') : 'none this week'}</p>
      <p style={{ margin: 0 }}><strong>Public holidays:</strong> {holidays.length ? holidays.map(x => `${x.holiday} (${dayMonth(x.date)}), ${x.status === 'closed' ? 'closed' : 'empty unless you say you\'re open'}`).join(' · ') : 'none this week'}</p>
      <p style={{ margin: 0 }}><strong>Recent sales:</strong> {i.sales_weekdays.length ? `used for ${i.sales_weekdays.map(x => x.slice(0, 3)).join(', ')}` : 'none for these days, so opening hours only'}</p>
      {change}
    </div>
  )
}

function RosterBuilder({ bid, weekStart, forecast, week, minCover, onChanged }: { bid: string; weekStart: string; forecast: FD[]; week: WeekRoster; minCover: number; onChanged: () => Promise<void> | void }) {
  // ROSTER-ONE — the roster shown here is the week's real one (pos_rosters), which the roster page, publish and
  // the staff portal read. Drafts from the old generator are still shown when a week has nothing newer.
  const [older, setOlder] = useState<{ id: string; reasoning: string | null; shifts: ShiftEntry[] } | null>(null)
  const [generating, setGenerating] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [warnings, setWarnings] = useState<string[]>([])
  const [holidays, setHolidays] = useState<Holiday[]>([])
  const [openHolidays, setOpenHolidays] = useState<string[]>([])
  const [refresh, setRefresh] = useState(0)

  // Back from Settings with new hours: check again.
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') setRefresh(n => n + 1) }
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [])

  const weekDates = weekDatesFrom(weekStart)

  const loadOlder = useCallback(async () => {
    try {
      const r = await fetch('/api/aria/roster').then(r => r.json())
      const match = ((r.rosters ?? []) as Roster[]).find(x => x.week_starting === weekStart && x.status === 'draft')
      const found = match ? templateShifts(match.shifts).shifts : []
      setOlder(match && found.length ? { id: match.id, reasoning: match.aria_reasoning ?? null, shifts: found } : null)
    } catch { setOlder(null) }
  }, [weekStart])
  useEffect(() => { setMsg(''); setErr(''); setWarnings([]); setHolidays([]); setOpenHolidays([]); if (bid) loadOlder() }, [bid, weekStart, loadOlder])

  const current = week && week.shifts.length > 0 ? week : null
  const isOlder = !current && !!older
  const shifts = current?.shifts ?? older?.shifts ?? []
  const reasoning = current ? current.reasoning : older?.reasoning ?? null
  const isDraft = current ? !current.published : isOlder

  async function generate(replace = false, open = openHolidays): Promise<void> {
    setGenerating(true); setErr(''); setMsg('')
    try {
      const r = await fetch('/api/aria/roster', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week_starting: weekStart, min_cover: minCover, open_holidays: open, replace, forecast: forecast.map(f => ({ date: f.date, predicted_revenue: f.predicted_revenue })) }),
      })
      // ROSTER-TIMEOUT — a crashed function answers with an HTML/text page, not JSON; say so in plain words.
      const d = await r.json().catch(() => ({ error: 'Could not generate the roster (' + r.status + '). Please try again.' }))
      if (r.status === 409 && !replace) { if (confirm(replaceQuestion(d))) return await generate(true, open); return }
      if (!r.ok || d.error) { setErr(d.error ?? 'Generation failed'); return }
      setWarnings(d.warnings ?? []); setHolidays(d.holidays ?? [])
      if (!d.roster) { setErr(d.reasoning ?? 'No shifts could be placed for this week.'); return }
      const cost = d.total_cost_cents > 0 ? ` · $${(d.total_cost_cents / 100).toFixed(2)} in wages${d.unknown_cost_shifts ? ' before the shifts with no pay rate' : ''}` : ''
      setMsg(`Draft saved · ${d.shifts.length} shifts · ${Number(d.total_hours).toFixed(1)}h${cost}`)
      await onChanged()
    } catch (e) { setErr((e as Error).message) }
    finally { setGenerating(false) }
  }

  async function publish() {
    if (!shifts.length) return
    if (!confirm(`Publish this roster and send shifts by SMS and email to anyone whose shift is new or changed?`)) return
    setPublishing(true); setErr(''); setMsg('')
    try {
      const r = await fetch('/api/staff/roster/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week_start: weekStart, shifts }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || d.error) setErr(d.error ?? 'The roster was not published. Please try again.')
      else { setMsg(publishedWords(d)); await onChanged() }
    } catch (e) { setErr((e as Error).message) }
    setPublishing(false)
  }

  async function discard() {
    if (!confirm('Discard this draft roster?')) return
    setErr('')
    const r = isOlder && older
      ? await fetch(`/api/aria/roster?id=${older.id}`, { method: 'DELETE' }).catch(() => null)
      : await fetch('/api/staff/roster', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week_start: weekStart, shifts: [], status: 'draft' }) }).catch(() => null)
    if (!r?.ok) { setErr('The draft was not discarded. Please try again.'); return }
    setWarnings([]); setHolidays([]); setOlder(null); setMsg('Discarded.'); await onChanged()
  }

  // Group shifts by staff for the grid
  const byStaff: Record<string, { name: string; role?: string | null; shifts: Record<string, ShiftEntry[]> }> = {}
  for (const s of shifts) {
    byStaff[s.staff_member_id] ??= { name: s.staff_name, role: s.role, shifts: {} }
    ;(byStaff[s.staff_member_id].shifts[s.start_time.slice(0, 10)] ??= []).push(s)
  }
  const staffRows = Object.entries(byStaff)
  const unpriced = shifts.filter(s => !(s.cost_cents > 0)).length

  return (
    <div style={{ ...card, marginBottom: 16 }}>
      <p style={{ fontSize: 13, fontWeight: 700, margin: 0 }}>✦ Roster generator</p>
      <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 2 }}>Only on days you&apos;re open, inside your hours</p>
      <WhatWillBeUsed weekStart={weekStart} refresh={refresh} />
      <div style={{ marginBottom: 8 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button className="ws-btn" onClick={() => generate()} disabled={generating} style={{ ...smBtn(G2), padding: '6px 14px', fontSize: 12, opacity: generating ? 0.6 : 1 }}>
            {generating ? '✨ Generating…' : shifts.length ? '✨ Regenerate' : '✨ Generate roster'}
          </button>
          {shifts.length > 0 && isDraft && (
            <>
              <button className="ws-btn" onClick={publish} disabled={publishing} style={{ ...smBtn(G), padding: '6px 14px', fontSize: 12, opacity: publishing ? 0.6 : 1 }}>
                {publishing ? 'Publishing…' : '✓ Publish & notify staff'}
              </button>
              <button className="ws-btn" onClick={discard} style={{ ...smBtn('#ef4444'), padding: '6px 14px', fontSize: 12 }}>Discard</button>
            </>
          )}
        </div>
      </div>
      {msg && <p role="status" style={{ fontSize: 12, color: G, margin: '6px 0' }}>{msg}</p>}
      {err && <p role="alert" style={{ fontSize: 12, color: '#ef4444', margin: '6px 0' }}>⚠ {err}</p>}
      <Notes items={warnings} />
      <HolidayButtons holidays={holidays} disabled={generating} onOpen={date => { const next = [...openHolidays, date]; setOpenHolidays(next); generate(shifts.length > 0, next) }} />
      {isOlder && <p style={{ fontSize: 12, color: '#f59e0b', margin: '6px 0' }}>This is an older draft that isn&apos;t on your roster page. Generate a new one, or publish it to put it there.</p>}
      {reasoning && (
        <div style={{ background: 'rgba(99,102,241,0.06)', borderLeft: '3px solid #6366f1', borderRadius: '0 8px 8px 0', padding: '8px 12px', margin: '8px 0', fontSize: 12, color: 'rgba(255,255,255,0.7)', lineHeight: 1.5 }}>
          {reasoning}
        </div>
      )}
      {staffRows.length > 0 && (
        <div className="ws-cards">
          {weekDates.map((d, i) => {
            const on = shifts.filter(s => s.start_time.slice(0, 10) === d).sort((a, b) => a.start_time.localeCompare(b.start_time))
            return (
              <div key={d} style={{ borderTop: '1px solid rgba(255,255,255,0.08)', padding: '10px 0' }}>
                <p style={{ fontSize: 13, fontWeight: 700, margin: '0 0 4px' }}>{DAY_SHORT[i]} {Number(d.slice(8))}</p>
                {on.length === 0 && <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', margin: 0 }}>No shifts</p>}
                {on.map(s => (
                  <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13, padding: '4px 0' }}>
                    <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{s.staff_name}{s.role ? <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)' }}> · {s.role}</span> : null}</span>
                    <span style={{ whiteSpace: 'nowrap', color: s.hours > 10 ? '#ef4444' : G, fontWeight: 600 }}>{fmtTime(s.start_time)}–{fmtTime(s.end_time)} <span style={{ fontWeight: 400, color: 'rgba(255,255,255,0.5)' }}>{s.hours.toFixed(1)}h</span></span>
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      )}
      {staffRows.length > 0 && (
        <div className="ws-table" style={{ overflowX: 'auto', marginTop: 8 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11, minWidth: 700 }}>
            <thead>
              <tr style={{ background: 'rgba(255,255,255,0.03)' }}>
                <th style={{ textAlign: 'left', padding: '6px 10px', fontSize: 10, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', letterSpacing: '0.05em', position: 'sticky', left: 0, background: '#141a17' }}>Staff</th>
                {weekDates.map((d, i) => (
                  <th key={d} style={{ padding: '6px 8px', fontSize: 10, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', textAlign: 'center' }}>{DAY_SHORT[i]}<br /><span style={{ fontSize: 9 }}>{d.slice(8)}</span></th>
                ))}
                <th style={{ padding: '6px 8px', fontSize: 10, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', textAlign: 'center' }}>Hrs</th>
              </tr>
            </thead>
            <tbody>
              {staffRows.map(([staffId, info]) => {
                const totalHrs = Object.values(info.shifts).flat().reduce((a, s) => a + s.hours, 0)
                return (
                  <tr key={staffId} style={{ borderTop: '1px solid rgba(255,255,255,0.04)' }}>
                    <td style={{ padding: '6px 10px', fontWeight: 600, position: 'sticky', left: 0, background: '#141a17' }}>{info.name}{info.role ? <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.55)', marginLeft: 6 }}>{info.role}</span> : null}</td>
                    {weekDates.map(d => (
                      <td key={d} style={{ padding: 4, textAlign: 'center' }}>
                        {info.shifts[d]?.length ? info.shifts[d].map(s => {
                          const over = s.hours > 10
                          return (
                            <div key={s.id} style={{ padding: '3px 5px', marginBottom: 2, borderRadius: 5, background: over ? 'rgba(239,68,68,0.1)' : 'rgba(127,184,151,0.1)', border: '1px solid ' + (over ? 'rgba(239,68,68,0.3)' : 'rgba(127,184,151,0.25)') }} title={over ? '>10h shift' : undefined}>
                              <div style={{ fontSize: 10, fontWeight: 600, whiteSpace: 'nowrap' }}>{fmtTime(s.start_time)}–{fmtTime(s.end_time)}</div>
                              <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.5)' }}>{s.hours.toFixed(1)}h</div>
                            </div>
                          )
                        }) : <span style={{ color: 'rgba(255,255,255,0.15)' }}>—</span>}
                      </td>
                    ))}
                    <td style={{ padding: '6px 8px', textAlign: 'center', fontWeight: 700, color: totalHrs > 38 ? '#f59e0b' : G }}>{totalHrs.toFixed(1)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {staffRows.length > 0 && (
        <div style={{ marginTop: 8, display: 'flex', gap: 16, fontSize: 11, color: 'rgba(255,255,255,0.5)', flexWrap: 'wrap' }}>
          <span>Total: <strong style={{ color: '#e8ede7' }}>{shifts.reduce((a, s) => a + s.hours, 0).toFixed(1)}h</strong></span>
          {/* An older draft's cost was a flat guess, and a shift with no pay rate has no cost: neither is shown as money. */}
          <span>Labour cost: <strong style={{ color: '#f59e0b' }}>{isOlder || unpriced === shifts.length ? 'unknown' : `A$${(shifts.reduce((a, s) => a + s.cost_cents, 0) / 100).toFixed(2)}`}</strong>{!isOlder && unpriced > 0 && unpriced < shifts.length ? ` without ${unpriced} with no pay rate` : ''}</span>
          <span style={{ padding: '2px 8px', borderRadius: 99, background: !isDraft ? 'rgba(127,184,151,0.15)' : 'rgba(99,102,241,0.15)', color: !isDraft ? G : '#a5b4fc', fontWeight: 700, textTransform: 'uppercase', fontSize: 9 }}>{isDraft ? 'draft' : 'published'}</span>
        </div>
      )}
      {!shifts.length && !generating && (
        <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 6 }}>No roster for this week yet.</p>
      )}
    </div>
  )
}

function TimesheetTab({ bid }: { bid: string }) {
  const [sessions, setSessions] = useState<TS[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const tz = useVenueTz()
  const [week, setWeek] = useState(() => venueMonday(tz))
  const [exportStart, setExportStart] = useState('')
  const [exportEnd, setExportEnd] = useState('')
  const [exporting, setExporting] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadedWeek, setLoadedWeek] = useState('')

  const load = useCallback(() => {
    apiFetch<{ sessions?: TS[] }>(`/api/pos/timesheets?${q(venueDayWindow(week, weekDatesFrom(week)[6], tz))}`).then(d => { setSessions(d.sessions ?? []); setLoadFailed(false) }).catch(() => setLoadFailed(true)).finally(() => setLoadedWeek(week))
  }, [week, tz])
  useEffect(() => { if (bid) load() }, [bid, week, load])

  // APPROVE-FIX-1 (23 Dec, founder: "approve does nothing, pending forever") — the approvals were saved; the list
  // never read them back. The row now turns Approved as soon as the server says so, and a refusal is shown.
  const [approving, setApproving] = useState<Set<string>>(new Set())
  const [approveNote, setApproveNote] = useState<string | null>(null)
  const approveMany = async (ids: string[]) => {
    setApproving(new Set(ids)); setApproveNote(null)
    const failed: string[] = [], ok = new Set<string>()
    await Promise.all(ids.map(async id => {
      try {
        const r = await fetch('/api/pos/timesheets', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: id, approve: true }) })
        if (r.ok) ok.add(id)
        else failed.push(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'It could not be approved.')
      } catch { failed.push('Your connection dropped, so nothing was approved. Try again.') }
    }))
    setSessions(prev => prev.map(s => ok.has(s.id) ? { ...s, approved: true, status: 'approved' } : s))
    setSelected(prev => new Set([...prev].filter(id => !ok.has(id))))
    setApproving(new Set())
    if (failed.length) setApproveNote(`${failed.length} not approved: ${failed[0]}`)
  }
  const approve = (id: string) => approveMany([id])
  const waiting = sessions.filter(s => selected.has(s.id) && !s.approved && s.clock_out).map(s => s.id)
  const approveAll = () => approveMany(waiting)
  const wall = (iso: string) => localWallClock(iso, tz ?? 'Australia/Melbourne')
  const csvExport = () => {
    const rows = [['Staff', 'Clock In', 'Clock Out', 'Hours', 'Rate ($/hr)', 'Cost', 'Status'],
      ...sessions.map(s => { const h = (s.total_minutes ?? 0) / 60; const r = (s.pay_rate_cents ?? 0) / 100; return [s.staff_name, wall(s.clock_in).replace('T', ' '), s.clock_out ? wall(s.clock_out).replace('T', ' ') : '', h.toFixed(2), r.toFixed(2), (h * r).toFixed(2), s.approved ? 'Approved' : 'Pending'] })]
    const a = document.createElement('a'); a.href = 'data:text/csv,' + encodeURIComponent(rows.map(r => r.join(',')).join('\n')); a.download = `timesheets-${week}.csv`; a.click()
    reportBrowserExport({ businessId: bid, kind: 'staff', rowCount: sessions.length, source: `Staff timesheets CSV (week of ${week})` }) // SCAM-FIX-1 P5
  }
  const exportPayroll = async (format: 'csv' | 'pdf') => {
    if (!exportStart || !exportEnd) { alert('Select start and end dates for payroll export'); return }
    setExporting(true)
    const url = '/api/pos/timesheets/export?start_date=' + exportStart + '&end_date=' + exportEnd + '&format=' + format
    const r = await fetch(url)
    if (!r.ok) { const d = await r.json().catch(() => ({})); alert((d as Record<string,string>).error ?? 'Export failed'); setExporting(false); return }
    const blob = await r.blob()
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'payroll-' + exportStart + '-to-' + exportEnd + '.' + format; a.click()
    setExporting(false)
  }

  const done = sessions.filter(s => s.clock_out)
  const totals: Record<string, { hrs: number; cost: number }> = {}
  done.forEach(s => { totals[s.staff_name] = totals[s.staff_name] ?? { hrs: 0, cost: 0 }; const h = (s.total_minutes ?? 0) / 60; const r = (s.pay_rate_cents ?? 0) / 100; totals[s.staff_name].hrs += h; totals[s.staff_name].cost += h * r })

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <button onClick={() => setWeek(w => shiftWeek(w, -1))} style={smBtn()}>‹ Prev</button>
        <span style={{ fontSize: 13, fontWeight: 600 }}>Week of {formatAuDate(week)}</span>
        <button onClick={() => setWeek(w => shiftWeek(w, 1))} style={smBtn()}>Next ›</button>
        {waiting.length > 0 && <button onClick={approveAll} disabled={approving.size > 0} style={smBtn(G2)}>{approving.size > 0 ? 'Approving…' : `Approve ${waiting.length}`}</button>}
        <button onClick={csvExport} style={smBtn()}>Export CSV</button>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, alignItems: 'center', flexWrap: 'wrap', padding: '10px 14px', background: 'rgba(127,184,151,0.05)', borderRadius: 8, border: '1px solid rgba(127,184,151,0.12)' }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: G }}>Export payroll</span>
        <input type="date" value={exportStart} onChange={e => setExportStart(e.target.value)} style={{ ...inp, height: 28, padding: '4px 8px' }} />
        <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>to</span>
        <input type="date" value={exportEnd} onChange={e => setExportEnd(e.target.value)} style={{ ...inp, height: 28, padding: '4px 8px' }} />
        <button onClick={() => exportPayroll('csv')} disabled={exporting} style={{ ...smBtn(G2), opacity: exporting ? 0.5 : 1 }}>CSV</button>
        <button onClick={() => exportPayroll('pdf')} disabled={exporting} style={{ ...smBtn(), opacity: exporting ? 0.5 : 1 }}>PDF</button>
        {exporting && <span style={{ fontSize: 11, color: G }}>Generating…</span>}
      </div>
      {approveNote && <p role="alert" style={{ fontSize: 12, color: '#f59e0b', margin: '0 0 10px' }}>{approveNote}</p>}
      <div className="m-table-cards" style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
          <thead><tr style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
            {['', 'Staff', 'Date', 'Clock In', 'Clock Out', 'Hours', 'Cost', 'Status', ''].map((h, i) => <th key={i} style={{ padding: '6px 10px', textAlign: 'left', fontSize: 10, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{h}</th>)}
          </tr></thead>
          <tbody>{sessions.map(s => {
            const hrs = (s.total_minutes ?? 0) / 60; const rate = (s.pay_rate_cents ?? 0) / 100
            return (
              <tr key={s.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                <td data-label={s.approved || !s.clock_out ? undefined : 'Select'} style={{ padding: '6px 10px' }}><input type="checkbox" aria-label={`Select ${s.staff_name}`} checked={selected.has(s.id)} onChange={e => { const ns = new Set(selected); e.target.checked ? ns.add(s.id) : ns.delete(s.id); setSelected(ns) }} /></td>
                <td data-label="Staff" style={{ padding: '6px 10px', fontWeight: 600 }}>{s.staff_name}</td>
                <td data-label="Date" style={{ padding: '6px 10px', color: 'rgba(255,255,255,0.5)' }}>{formatAuDate(wall(s.clock_in).slice(0, 10))}</td>
                <td data-label="Clock in" style={{ padding: '6px 10px' }}>{wall(s.clock_in).slice(11, 16)}</td>
                <td data-label="Clock out" style={{ padding: '6px 10px' }}>{s.clock_out ? wall(s.clock_out).slice(11, 16) : <span style={{ color: G }}>Active</span>}</td>
                <td data-label="Hours" style={{ padding: '6px 10px' }}>{fmtHrs(s.total_minutes)}</td>
                <td data-label="Cost" style={{ padding: '6px 10px', color: G }}>{s.total_minutes == null ? '—' : rate > 0 ? `$${(hrs * rate).toFixed(2)}` : 'No pay rate'}</td>
                <td data-label="Status" style={{ padding: '6px 10px' }}><span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: s.approved ? 'rgba(16,185,129,0.15)' : 'rgba(255,255,255,0.06)', color: s.approved ? '#10b981' : 'rgba(255,255,255,0.55)' }}>{s.approved ? 'Approved' : 'Pending'}</span></td>
                <td style={{ padding: '6px 10px' }}>{!s.approved && s.clock_out && <button className="m-full" onClick={() => approve(s.id)} disabled={approving.has(s.id)} style={smBtn(G2)}>{approving.has(s.id) ? 'Approving…' : 'Approve'}</button>}</td>
              </tr>
            )
          })}</tbody>
        </table>
        {sessions.length === 0 && <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', padding: '16px 0', textAlign: 'center' }}>{loadedWeek !== week ? 'Loading timesheets…' : loadFailed ? 'The timesheets could not be loaded. Reload the page.' : 'No timesheets for this week.'}</p>}
      </div>
      {Object.keys(totals).length > 0 && (
        <div style={{ ...card, marginTop: 14 }}>
          <p style={{ fontSize: 11, fontWeight: 700, marginBottom: 8 }}>Weekly totals per staff</p>
          {Object.entries(totals).map(([name, v]) => (
            <div key={name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
              <span>{name}</span><span style={{ color: G }}>{v.hrs.toFixed(1)}h · ${v.cost.toFixed(2)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function PerformanceTab({ bid }: { bid: string }) {
  const [rows, setRows] = useState<PerfRow[]>([])
  const [period, setPeriod] = useState(30)
  const [loading, setLoading] = useState(false)
  const tz = useVenueTz()

  useEffect(() => {
    if (!bid) return
    setLoading(true)
    const since = new Date(Date.now() - period * 86400000).toISOString()
    const todayV = venueToday(tz) // FIX-ROUND-5 P2 — the last 7 venue days, venue midnight to venue midnight
    Promise.all([
      fetch(`/api/pos/sales?business_id=${bid}&limit=2000&since=${since}`).then(r => r.json()),
      fetch(`/api/pos/timesheets?${q(venueDayWindow(addDaysYmd(todayV, -7), todayV, tz))}`).then(r => r.json()),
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
  }, [bid, period, tz])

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

function LeaveTab({ bid }: { bid: string }) {
  const [leave, setLeave] = useState<LR[]>([])
  const [form, setForm] = useState({ staff_name: '', leave_type: 'annual', start_date: '', end_date: '', notes: '' })
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => { fetch('/api/pos/staff-leave').then(r => r.json()).then(d => setLeave(d.leave ?? [])).catch(() => {}) }, [])
  useEffect(() => { if (bid) load() }, [bid, load])

  const update = (id: string, status: string) => saveFetch(`/api/pos/staff-leave?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) }).then(load)
  const save = async () => {
    if (!form.start_date || !form.end_date) return
    setSaving(true)
    const r = await saveFetch('/api/pos/staff-leave', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form }) })
    setSaving(false)
    if (!r.ok) return
    setAdding(false); setForm({ staff_name: '', leave_type: 'annual', start_date: '', end_date: '', notes: '' }); load()
  }

  const SC: Record<string, string> = { pending: '#f59e0b', approved: '#10b981', declined: '#ef4444' }
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14, alignItems: 'center' }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{leave.length} requests</span>
        <button onClick={() => setAdding(!adding)} style={smBtn(G2)}>+ New request</button>
      </div>
      {adding && (
        <div style={{ ...card, marginBottom: 14 }}>
          <p style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>New leave request</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input placeholder="Staff name" value={form.staff_name} onChange={e => setForm({ ...form, staff_name: e.target.value })} style={inp} />
            <select value={form.leave_type} onChange={e => setForm({ ...form, leave_type: e.target.value })} style={{ ...inp, background: '#1a2420' }}>
              {['annual', 'sick', 'personal', 'unpaid'].map(t => <option key={t} value={t} style={{ background: '#1a2420' }}>{t}</option>)}
            </select>
            <input type="date" value={form.start_date} onChange={e => setForm({ ...form, start_date: e.target.value })} style={inp} />
            <input type="date" value={form.end_date} onChange={e => setForm({ ...form, end_date: e.target.value })} style={inp} />
            <input placeholder="Notes (optional)" value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} style={{ ...inp, minWidth: 150 }} />
            <button onClick={save} disabled={saving} style={smBtn(G2)}>{saving ? 'Saving…' : 'Submit'}</button>
          </div>
        </div>
      )}
      {leave.length === 0
        ? <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)' }}>No leave requests.</p>
        : leave.map(l => (
          <div key={l.id} style={{ ...card, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            {l.staff_name && <Avatar name={l.staff_name} size={32} />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ fontSize: 13, fontWeight: 600, margin: 0 }}>{l.staff_name ?? 'Staff'} · <span style={{ fontWeight: 400, color: 'rgba(255,255,255,0.5)', textTransform: 'capitalize' }}>{l.leave_type}</span></p>
              <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', margin: 0 }}>{formatAuDate(l.start_date)} to {formatAuDate(l.end_date)}{l.notes ? ` · ${l.notes}` : ''}</p>
            </div>
            <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 4, background: `${SC[l.status] ?? '#fff'}20`, color: SC[l.status] ?? 'rgba(255,255,255,0.5)', textTransform: 'capitalize' }}>{l.status}</span>
            {l.status === 'pending' && (
              <div style={{ display: 'flex', gap: 6 }}>
                <button onClick={() => update(l.id, 'approved')} style={smBtn(G2)}>Approve</button>
                <button onClick={() => update(l.id, 'declined')} style={smBtn('#ef4444')}>Decline</button>
              </div>
            )}
          </div>
        ))}
    </div>
  )
}

function PortalBadge({ member }: { member: MR }) {
  const [resending, setResending] = useState(false)
  const [msg, setMsg] = useState('')
  const resend = async () => {
    if (!member.business_id) return; setResending(true)
    const r = await fetch('/api/staff/invite/resend', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_member_id: member.id, business_id: member.business_id }) })
    const j = await r.json(); setMsg(r.ok ? `Resent to ${j.email}` : (j.error ?? 'Failed')); setResending(false)
  }
  if (member.portal_enabled || (member.user_id && member.invite_sent_at)) return <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'rgba(16,185,129,0.2)', color: '#10b981' }}>Active</span>
  if (member.invite_sent_at) return (
    <div>
      <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'rgba(245,158,11,0.2)', color: '#f59e0b' }}>Invited</span>
      <button onClick={resend} disabled={resending} style={{ display: 'block', fontSize: 10, color: G, background: 'none', border: 'none', cursor: 'pointer' }}>{resending ? '…' : 'Resend'}</button>
      {msg && <span style={{ fontSize: 10, color: msg.startsWith('Resent') ? G : '#ef4444' }}>{msg}</span>}
    </div>
  )
  return <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)' }}>Not invited</span>
}

function TeamTab({ bid }: { bid: string }) {
  const [members, setMembers] = useState<MR[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('active')

  const load = useCallback((q: string, s: string) => {
    setLoading(true)
    const p = new URLSearchParams({ status: s }); if (q) p.set('q', q)
    fetch(`/api/staff/members?${p}`).then(r => r.json()).then(d => setMembers(d.members ?? [])).finally(() => setLoading(false))
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(search, statusFilter) }, [statusFilter])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(() => load(search, statusFilter), 350); return () => clearTimeout(t) }, [search])

  const dn = (m: MR) => m.preferred_name ?? `${m.first_name} ${m.last_name}`
  const pay = (m: MR) => m.pay_rate_cents ? `$${(m.pay_rate_cents / 100).toFixed(2)}/hr` : '—'
  const SC: Record<string, [string, string]> = { active: ['rgba(16,185,129,0.2)', '#10b981'], inactive: ['rgba(245,158,11,0.2)', '#f59e0b'], terminated: ['rgba(239,68,68,0.2)', '#ef4444'] }
  const visaDaysLeft = (m: MR) => {
    if (!m.visa_expiry_date) return null
    return Math.ceil((new Date(m.visa_expiry_date).getTime() - Date.now()) / 86400000)
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap', alignItems: 'center' }}>
        <input type="text" placeholder="Search name or position…" value={search} onChange={e => setSearch(e.target.value)} style={{ ...inp, width: 220 }} />
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ ...inp, background: '#1a2420' }}>
          {['active', 'inactive', 'terminated', 'all'].map(s => <option key={s} value={s} style={{ background: '#1a2420' }}>{s[0].toUpperCase() + s.slice(1)}</option>)}
        </select>
        <Link href="/dashboard/staff/new" style={{ padding: '7px 14px', borderRadius: 8, background: '#2D5240', color: '#9AD0B2', fontSize: 12, fontWeight: 600, textDecoration: 'none' }}>+ Add staff</Link>
      </div>
      {loading
        ? <p style={{ textAlign: 'center', padding: '32px 0', fontSize: 12, color: 'rgba(255,255,255,0.5)' }}>Loading…</p>
        : members.length === 0
          ? <div style={{ textAlign: 'center', padding: '48px 0', color: 'rgba(255,255,255,0.5)' }}><p>No staff found.</p><Link href="/dashboard/staff/new" style={{ color: G, fontSize: 12 }}>Add first member →</Link></div>
          : <div className="m-table-cards" style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
              <thead><tr style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                {['Name', 'Position', 'Type', 'Pay', 'Skills', 'Visa', 'Portal', 'Status', ''].map((h, i) => <th key={i} style={{ padding: '6px 10px', textAlign: 'left', fontSize: 10, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{h}</th>)}
              </tr></thead>
              <tbody>{members.map(m => (
                <tr key={m.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                  <td style={{ padding: '8px 10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ width: 30, height: 30, borderRadius: '50%', flexShrink: 0, background: m.color ?? '#6366f1', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: '#fff' }}>{m.first_name[0]}{m.last_name[0]}</div>
                      <div style={{ textAlign: 'left', minWidth: 0 }}><p style={{ fontWeight: 600, margin: 0 }}>{dn(m)}</p><p style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', margin: 0 }}>{m.work_email ?? m.personal_email ?? ''}</p></div>
                    </div>
                  </td>
                  <td data-label="Position" style={{ padding: '8px 10px', color: 'rgba(255,255,255,0.5)' }}>{m.position}</td>
                  <td data-label="Type" style={{ padding: '8px 10px', color: 'rgba(255,255,255,0.5)', textTransform: 'capitalize' }}>{(m.employment_type ?? '').replace('_', ' ')}</td>
                  <td data-label="Pay" style={{ padding: '8px 10px', color: 'rgba(255,255,255,0.5)' }}>{pay(m)}</td>
                  <td data-label={m.staff_member_skills?.length ? 'Skills' : undefined} style={{ padding: '8px 10px' }}><div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>{(m.staff_member_skills ?? []).slice(0, 2).map((s, j) => s.staff_skills && <span key={j} style={{ fontSize: 9, padding: '1px 5px', borderRadius: 3, background: (s.staff_skills.color ?? '#6366f1') + '33', color: s.staff_skills.color ?? '#6366f1' }}>{s.staff_skills.name}</span>)}</div></td>
                  <td data-label={m.visa_expiry_date ? 'Visa' : undefined} style={{ padding: '8px 10px' }}>{(() => { const d = visaDaysLeft(m); if (d === null) return null; const c = d < 30 ? '#ef4444' : d < 60 ? '#f59e0b' : '#10b981'; return <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: c + '20', color: c }} title={'Visa expires ' + (m.visa_expiry_date ?? '')}>{d <= 0 ? 'Expired' : d + 'd'}</span> })()}</td>
                  <td data-label="Portal" style={{ padding: '8px 10px' }}><PortalBadge member={m} /></td>
                  <td data-label="Status" style={{ padding: '8px 10px' }}><span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: SC[m.status]?.[0] ?? 'rgba(255,255,255,0.06)', color: SC[m.status]?.[1] ?? 'rgba(255,255,255,0.5)', textTransform: 'capitalize' }}>{m.status}</span></td>
                  <td style={{ padding: '8px 10px' }}><Link href={`/dashboard/staff/${m.id}`} style={{ fontSize: 11, color: G }}>View →</Link></td>
                </tr>
              ))}</tbody>
            </table>
          </div>}
      <div style={{ marginTop: 16, padding: '12px 16px', background: 'rgba(59,130,246,0.05)', border: '1px solid rgba(59,130,246,0.15)', borderRadius: 10 }}>
        <p style={{ fontSize: 12, fontWeight: 600, color: '#3B82F6', marginBottom: 4 }}>Payroll & Xero integration</p>
        <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginBottom: 8 }}>Aria tracks hours and wages. Transfer payroll via your accounting software.</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <a href="https://www.xero.com/au/accounting-software/payroll/" target="_blank" rel="noopener noreferrer" style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid rgba(59,130,246,0.3)', color: '#3B82F6', fontSize: 11, fontWeight: 600, textDecoration: 'none' }}>Connect Xero</a>
          <a href="https://www.myob.com/au" target="_blank" rel="noopener noreferrer" style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid rgba(59,130,246,0.3)', color: '#3B82F6', fontSize: 11, fontWeight: 600, textDecoration: 'none' }}>Connect MYOB</a>
        </div>
      </div>
    </div>
  )
}

export default function StaffPage() {
  const { business } = useBusinessContext()
  const bid = business?.id ?? ''
  const [tab, setTab] = useState<Tab>('schedule')
  // FIX-MOBILE-2 — profit-leaks and intelligence link to /dashboard/staff?tab=performance; the page
  // ignored ?tab= and always opened Schedule.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('tab')
    if (q) setTab(tabFromQuery<Tab>(q, ['schedule', 'timesheets', 'performance', 'leave', 'team'], 'schedule'))
  }, [])
  const TABS: { id: Tab; label: string }[] = [
    { id: 'schedule', label: 'Schedule' },
    { id: 'timesheets', label: 'Timesheets' },
    { id: 'performance', label: 'Performance' },
    { id: 'leave', label: 'Leave' },
    { id: 'team', label: 'Team' },
  ]
  return (
    <div className="m-pad" style={{ padding: 24, maxWidth: 1280, color: '#e8ede7' }}>
      <AriaSays businessId={business?.id ?? null} page="staff" />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Staff</h1>
          <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 4 }}>Rosters, timesheets, leave and performance</p>
        </div>
        {/* The roster was only linked under a week that already had shifts, so an empty week had no way in. */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link href="/dashboard/staff/roster" style={{ padding: '8px 16px', borderRadius: 8, background: '#7FB897', color: '#10201a', fontSize: 14, fontWeight: 700, textDecoration: 'none' }}>Open roster</Link>
          <Link href="/dashboard/staff/new" style={{ padding: '8px 16px', borderRadius: 8, background: '#2D5240', color: '#9AD0B2', fontSize: 14, fontWeight: 600, textDecoration: 'none' }}>+ Add staff</Link>
        </div>
      </div>
      {bid && <NeedsYou venue={business?.name ?? ''} />}
      {bid && <LiveWidget bid={bid} />}
      {bid && <ClockWidget bid={bid} />}
      {bid && (tab === 'schedule' || tab === 'timesheets') && <LabourMetrics bid={bid} />}
      <div className="m-tab-scroll" style={{ display: 'flex', gap: 6, marginBottom: 20, borderBottom: '1px solid rgba(255,255,255,0.06)', paddingBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        {TABS.map(t => <button key={t.id} onClick={() => setTab(t.id)} style={tabBtnStyle(tab === t.id)}>{t.label}</button>)}
        {/* FIX-ROUND-4B — on a phone this divider scrolled into view as a stray line right after "Team"; hidden ≤640px. */}
        <span className="m-hide-phone" style={{ width: 1, height: 18, background: 'rgba(255,255,255,0.08)', margin: '0 2px', flexShrink: 0 }} />
        <Link href="/dashboard/staff/messages" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>Messages</Link>
        <Link href="/dashboard/staff/announcements" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>Announcements</Link>
        <Link href="/dashboard/staff/training" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>Training</Link>
        {/* TEAM-3 — the owner side of leave and of what managers may do. */}
        <Link href="/dashboard/staff/leave" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>Leave</Link>
        <Link href="/dashboard/staff/onboarding" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>New starters</Link>
        <Link href="/dashboard/staff/people" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>People</Link>
        <Link href="/dashboard/staff/hiring" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>Hiring</Link>
        <Link href="/dashboard/staff/reports" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>Reports</Link>
        <Link href="/dashboard/staff/sites" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>Sites</Link>
        <Link href="/dashboard/staff/handbook" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>Handbook</Link>
        <Link href="/dashboard/staff/away" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>Someone is away</Link>
        <Link href="/dashboard/staff/rules" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>Roster rules</Link>
        <Link href="/dashboard/staff/import" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>Import staff</Link>
        <Link href="/dashboard/staff/permissions" style={{ ...tabBtnStyle(false), textDecoration: 'none' }}>Permissions</Link>
      </div>
      {tab === 'schedule' && bid && <ScheduleTab bid={bid} />}
      {tab === 'timesheets' && bid && <TimesheetTab bid={bid} />}
      {tab === 'performance' && bid && <PerformanceTab bid={bid} />}
      {tab === 'performance' && bid && <div style={{ marginTop: 16 }}><JoinCreditPanel key={bid} /></div>}
      {tab === 'leave' && bid && <LeaveTab bid={bid} />}
      {tab === 'team' && <TeamTab bid={bid} />}
    </div>
  )
}
