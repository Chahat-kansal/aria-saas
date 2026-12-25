'use client'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { WhosIn } from '@/components/staff/WhosIn'
import { NeedsYou } from '@/components/staff/NeedsYou'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { useRouter } from 'next/navigation'
import { AriaSays } from '@/components/dashboard/AriaSays'
import { clockInOptions, type PickerOption } from '@/lib/staff/clock-in-picker'
import { usableShifts } from '@/lib/staff/roster-shape'
import { localWallClock } from '@/lib/staff/award-pay'
import type { ShiftEntry } from '@/lib/staff/roster'
import { venueMonday, venueToday, venueDayWindow } from '@/lib/staff/schedule-week'

const G = 'var(--team-accent, #7FB897)', G2 = 'var(--team-accent, #1D9E75)'
const card: React.CSSProperties = { background: 'var(--bg-surface, rgba(255,255,255,0.03))', border: '1px solid var(--divider, rgba(255,255,255,0.06))', borderRadius: 10, padding: 16 }
const smBtn = (c = G2): React.CSSProperties => ({ padding: '4px 12px', borderRadius: 6, border: `1px solid color-mix(in srgb, ${c} 27%, transparent)`, background: `color-mix(in srgb, ${c} 8%, transparent)`, color: c, fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' })
const inp: React.CSSProperties = { padding: '6px 10px', background: 'var(--team-field, rgba(255,255,255,0.05))', border: '1px solid var(--divider, rgba(255,255,255,0.1))', borderRadius: 6, color: 'var(--text-primary, #E8EDE7)', fontSize: 12, fontFamily: 'inherit' }

interface TS { id: string; staff_name: string; clock_in: string; clock_out: string | null; total_minutes: number | null }

const COLORS = ['#6366f1','#10b981','#f59e0b','#ef4444','#8b5cf6','#06b6d4']
const ini = (n: string) => n.split(' ').map(x => x[0]).join('').toUpperCase().slice(0, 2)
const avatarBg = (n: string) => COLORS[(n.charCodeAt(0) ?? 0) % COLORS.length]
// FIX-ROUND-5 P2 — weeks and days are the VENUE's, not the device's and not UTC (see lib/staff/schedule-week.ts).
// The old monOfWeek() rendered local midnight as a UTC date, so on an Australian phone the week ran Sun–Sat.
// `businesses.timezone` arrives on the provider's row (it selects *); null → Melbourne, the rail's default.
function useVenueTz(): string | null {
  const { business } = useBusinessContext()
  return (business as unknown as { timezone?: string | null } | null)?.timezone ?? null
}
const q = (w: { from: string; to: string }) => `from=${encodeURIComponent(w.from)}&to=${encodeURIComponent(w.to)}`

// SPEED-1 — the ON SHIFT strip and the clock widget both show today's sessions on the same 30 s beat. M23 — they read one
// address through the one cache, so they send one request, and a clock-in or out makes both read again at once.
function useTodaySheets(bid: string) {
  const tz = useVenueTz(), day = venueToday(tz)
  return useRead<{ sessions?: TS[] }>(bid ? `/api/pos/timesheets?${q(venueDayWindow(day, day, tz))}` : null, { what: 'today’s clock-ins', every: 30_000 })
}

function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  return <div style={{ width: size, height: size, borderRadius: '50%', background: avatarBg(name), display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.36, fontWeight: 700, color: 'var(--team-on-accent, #fff)', flexShrink: 0 }}>{ini(name)}</div>
}

function LiveWidget({ bid }: { bid: string }) {
  // STAFF-FIX-2 — the strip once said "No staff currently clocked in" beside someone who just clocked in.
  const sheets = useTodaySheets(bid), active = (sheets.data?.sessions ?? []).filter(s => !s.clock_out)
  return (
    <div style={{ background: 'var(--bg-surface, rgba(29,158,117,0.05))', border: '1px solid var(--divider, rgba(29,158,117,0.15))', borderRadius: 10, padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
      <span style={{ fontSize: 11, color: G, fontWeight: 700, letterSpacing: '0.06em' }}>ON SHIFT</span>
      {active.length === 0
        ? <span style={{ fontSize: 12, color: 'var(--text-secondary, #A8B5A8)' }}>{sheets.error && !sheets.data ? 'Who is on could not be read just now' : 'No staff currently clocked in'}</span>
        : active.map(t => { const m = Math.floor((Date.now() - new Date(t.clock_in).getTime()) / 60000); return (<div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Avatar name={t.staff_name} size={24} /><span style={{ fontSize: 12 }}>{t.staff_name}</span><span style={{ fontSize: 10, color: 'var(--text-secondary, #A8B5A8)' }}>{Math.floor(m / 60)}h {m % 60}m</span></div>) })}
    </div>
  )
}

function ClockWidget({ bid }: { bid: string }) {
  const [name, setName] = useState<string>(() => (typeof window !== 'undefined' ? localStorage.getItem('aria-clock-name') ?? '' : ''))
  const [working, setWorking] = useState(false)
  const [msg, setMsg] = useState('')
  // FIX-ROUND-4B — pick from the active staff list instead of typing a name. `null` = list could not
  // be loaded → the free-text box stays as the fallback (nothing a manager could do before is lost).
  const team = useRead<{ members?: Parameters<typeof clockInOptions>[0] }>(bid ? '/api/staff/members?status=active' : null, { what: 'your team' })
  const options: PickerOption[] | null = team.data ? clockInOptions(team.data.members ?? []) : null

  const sheets = useTodaySheets(bid), who = name.trim().toLowerCase()
  const mine = who ? (sheets.data?.sessions ?? []).filter(s => (s.staff_name ?? '').toLowerCase() === who) : []
  const open = mine.find(s => !s.clock_out), active = open ? { id: open.id, clock_in: open.clock_in } : null
  let todayMins = open ? Math.floor((Date.now() - new Date(open.clock_in).getTime()) / 60000) : 0
  for (const s of mine) if (s.clock_out) todayMins += s.total_minutes ?? 0

  async function clockIn() {
    if (!name.trim()) { setMsg('Enter your name first'); return }
    if (typeof window !== 'undefined') localStorage.setItem('aria-clock-name', name.trim())
    setWorking(true); setMsg('')
    const r = await saveFetch('/api/pos/timesheets', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_name: name.trim() }) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) setMsg(d.error ?? 'Could not clock in')
    else { setMsg('Clocked in'); setTimeout(() => setMsg(''), 1800) }
    setWorking(false)
  }
  async function clockOut() {
    if (!active) return
    setWorking(true); setMsg('')
    const r = await saveFetch('/api/pos/timesheets', { inline: true, method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: active.id }) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) setMsg(d.error ?? 'Could not clock out')
    else { setMsg('Clocked out'); setTimeout(() => setMsg(''), 1800) }
    setWorking(false)
  }

  return (
    <div style={{ background: active ? 'var(--team-accent-soft, rgba(127,184,151,0.06))' : 'var(--bg-surface, rgba(255,255,255,0.02))', border: '1px solid ' + (active ? 'var(--team-line, rgba(127,184,151,0.25))' : 'var(--divider, rgba(255,255,255,0.06))'), borderRadius: 10, padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
      <span style={{ fontSize: 11, color: active ? G : 'var(--text-secondary, #A8B5A8)', fontWeight: 700, letterSpacing: '0.06em' }}>{active ? 'CLOCKED IN' : 'CLOCK IN/OUT'}</span>
      {options && options.length > 0 ? (
        <select value={options.some(o => o.value === name.trim()) ? name.trim() : ''} onChange={e => setName(e.target.value)}
          aria-label="Who is clocking in"
          style={{ ...inp, background: 'var(--team-field, #1a2420)', width: 200, maxWidth: '100%', height: 30, padding: '4px 8px' }}>
          <option value="" style={{ background: 'var(--team-field, #1a2420)' }}>Choose staff member…</option>
          {options.map(o => <option key={o.value} value={o.value} style={{ background: 'var(--team-field, #1a2420)' }}>{o.label}</option>)}
        </select>
      ) : options && options.length === 0 ? (
        <Link href="/dashboard/staff/new" style={{ fontSize: 12, color: G }}>Add a staff member to clock in →</Link>
      ) : (
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Your name"
          style={{ ...inp, width: 160, height: 28, padding: '4px 10px' }} />
      )}
      {active ? (
        <button onClick={clockOut} disabled={working} style={{ ...smBtn('var(--team-bad, #ef4444)'), opacity: working ? 0.5 : 1 }}>
          {working ? '…' : 'Clock out'}
        </button>
      ) : (
        <button onClick={clockIn} disabled={working || !name.trim() || (options !== null && !options.some(o => o.value === name.trim()))} style={{ ...smBtn(G2), opacity: (working || !name.trim() || (options !== null && !options.some(o => o.value === name.trim()))) ? 0.5 : 1 }}>
          {working ? '…' : 'Clock in'}
        </button>
      )}
      {todayMins > 0 && (
        <span style={{ fontSize: 11, color: 'var(--text-secondary, #A8B5A8)' }}>Today: <strong style={{ color: 'var(--text-primary, #E8EDE7)' }}>{Math.floor(todayMins / 60)}h {todayMins % 60}m</strong></span>
      )}
      {msg && <span style={{ fontSize: 11, color: msg.includes('not') || msg.includes('Could') ? 'var(--team-bad, #ef4444)' : G }}>{msg}</span>}
    </div>
  )
}

/** The week's published or draft shifts for today, next to who has clocked in. */
function RosteredToday() {
  const tz = useVenueTz()
  const read = useRead<{ roster?: { published?: boolean; status?: string } | null; shifts?: ShiftEntry[] }>(`/api/staff/roster?view=published&week_start=${venueMonday(tz)}`, { what: 'today’s roster', quiet: true }), j = read.data, today = venueToday(tz)
  const d = j ? { published: j.roster?.published === true || j.roster?.status === 'published', shifts: usableShifts(j.shifts, tz).shifts.filter(s => s.start_time.slice(0, 10) === today).sort((a, b) => a.start_time.localeCompare(b.start_time)) } : read.error ? 'failed' as const : null
  return (
    <section style={{ ...card, marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Rostered today</h2>
        <Link href="/dashboard/staff/roster" style={{ color: G, fontSize: 14.5, fontWeight: 600, padding: '12px 0' }}>Open roster</Link>
      </div>
      {d === null ? <div aria-busy="true" style={{ height: 40 }} />
        : d === 'failed' ? <p style={{ fontSize: 14, margin: 0 }}>Today&apos;s roster could not be loaded. Reload the page.</p>
        : d.shifts.length === 0 ? <p style={{ fontSize: 14, margin: 0, color: 'var(--text-secondary, #A8B5A8)' }}>Nobody is rostered today.</p>
        : <>{d.shifts.map(s => <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 15, padding: '7px 0', borderTop: '1px solid var(--divider, rgba(255,255,255,0.06))' }}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{s.staff_name}{s.declined_at ? <span style={{ color: 'var(--team-warn, #f59e0b)' }}> (can&apos;t work it)</span> : null}</span><span style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>{s.start_time.slice(11, 16)} to {s.end_time.slice(11, 16)}</span></div>)}
          {!d.published && <p style={{ fontSize: 14, margin: '6px 0 0', color: 'var(--team-warn, #f59e0b)' }}>This week is still a draft, so staff can&apos;t see it yet.</p>}</>}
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
    <div className="m-pad" style={{ padding: 24, maxWidth: 1400, color: 'var(--text-primary, #E8EDE7)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Today</h1>
        <Link href="/dashboard/staff/new" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 16px', borderRadius: 10, background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #fff)', fontSize: 14.5, fontWeight: 600, textDecoration: 'none' }}>Add staff</Link>
      </div>
      {/* TEAM-7 — who is in comes first: it is what this page is opened for in the middle of a shift. */}
      {bid && <WhosIn venue={business?.name ?? ''} />}
      <div style={{ maxWidth: 1000 }}>
      <AriaSays businessId={business?.id ?? null} page="staff" />
      {bid && <NeedsYou venue={business?.name ?? ''} />}
      {bid && <RosteredToday />}
      {bid && <LiveWidget bid={bid} />}
      {bid && <ClockWidget bid={bid} />}
      </div>
    </div>
  )
}
