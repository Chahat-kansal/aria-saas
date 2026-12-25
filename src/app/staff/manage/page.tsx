'use client'
/**
 * TEAM-3 — the manager's page in the staff app. It shows only what the owner has switched on for this person, and every
 * button goes through the same server routes the owner uses, which check the permission again and record the use. A
 * manager's own timesheet and leave are shown as "the owner decides this", never as a button.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { saveFetch } from '@/lib/api/save-fetch'
import { formatAuDate, addDaysYmd } from '@/lib/date-au'
import { finishDay } from '@/lib/staff/roster-shape'

const T = { ink: '#1F2A24', muted: '#55655C', card: '#FFFFFF', line: '#DDE5DF', green: '#2D5240', amber: '#8A5A00', red: '#A32A1F' }
const card: React.CSSProperties = { background: T.card, border: '1px solid ' + T.line, borderRadius: 14, padding: 14, marginBottom: 12 }
const btn = (primary = false): React.CSSProperties => ({ minHeight: 46, borderRadius: 10, border: primary ? 'none' : '1px solid #B9C7BE', background: primary ? T.green : '#fff', color: primary ? '#fff' : T.ink, fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', padding: '0 16px' })
const field: React.CSSProperties = { width: '100%', minWidth: 0, minHeight: 46, borderRadius: 10, border: '1px solid #B9C7BE', background: '#fff', color: T.ink, padding: '8px 12px', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box' }
const money = (c: number | null | undefined) => (c == null ? null : '$' + (c / 100).toFixed(2))
const hhmm = (iso: string) => iso.slice(11, 16)

interface Me { kind: string; name: string; staff_member_id: string | null; permissions: Array<{ id: string; label: string }>; team: Array<{ id: string; name: string; position: string | null }>; this_week: string; today: string }
interface Sheet { id: string; staff_member_id: string | null; name: string; date: string; from: string; to: string | null; hours: number | null; pay_cents: number | null; issues: Array<{ text: string }>; clean: boolean; approved: boolean; running: boolean }
interface Leave { id: string; staff_id: string; name: string; leave_type: string; start_date: string; end_date: string; status: string; warnings: string[] }
interface Shift { id: string; staff_member_id: string; staff_name: string; start_time: string; end_time: string; break_minutes: number; role: string | null; cost_cents: number | null; [k: string]: unknown }
interface Run { id: string; period_start: string; period_end: string; status: string; total_gross_cents: number | null; staff_count: number }

export default function ManagePage() {
  const [me, setMe] = useState<Me | null | 'failed'>(null), [said, setSaid] = useState('')
  useEffect(() => { fetch('/api/staff/manage').then(async r => setMe(r.ok ? await r.json() as Me : 'failed')).catch(() => setMe('failed')) }, [])
  if (me === 'failed') return <Wrap><p>This page could not be loaded. Go back and try again.</p></Wrap>
  if (!me) return <Wrap><div aria-busy="true" style={{ height: 120, borderRadius: 14, background: '#E9EFEB' }} /></Wrap>
  const can = (p: string) => me.permissions.some(x => x.id === p)
  return (
    <Wrap>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px' }}>Manage</h1>
      <p style={{ fontSize: 14.5, color: T.muted, lineHeight: 1.5, margin: '0 0 14px' }}>{me.permissions.length ? 'What the owner has asked you to look after. Each thing you do here is recorded with your name and the time.' : 'The owner has not switched anything on for you here.'}</p>
      {said && <p role="status" style={{ ...card, borderColor: T.green, fontSize: 14.5 }}>{said}</p>}
      {can('approve_timesheets') && <Timesheets me={me} say={setSaid} />}
      {can('approve_leave') && <LeaveList me={me} say={setSaid} />}
      {can('edit_roster') && <Roster me={me} say={setSaid} showCost={can('see_pay_rates')} />}
      {can('run_pay') && <Pay say={setSaid} />}
    </Wrap>
  )
}

function Wrap({ children }: { children: React.ReactNode }) {
  return <div style={{ maxWidth: 560, margin: '0 auto', padding: '16px 14px 90px', color: T.ink, fontFamily: 'Inter, system-ui, sans-serif' }}><Link href="/staff/portal" style={{ color: T.muted, fontSize: 14.5, display: 'inline-block', padding: '10px 0' }}>← My shifts</Link>{children}</div>
}

function Timesheets({ me, say }: { me: Me; say: (s: string) => void }) {
  const [week, setWeek] = useState(me.this_week), [d, setD] = useState<{ sheets: Sheet[]; clean: string[] } | null>(null), [busy, setBusy] = useState(false)
  const load = useCallback(async () => { const r = await fetch(`/api/staff/timesheets/review?week_start=${week}`); setD(r.ok ? await r.json() : { sheets: [], clean: [] }) }, [week])
  useEffect(() => { setD(null); void load() }, [load])
  const waiting = (d?.sheets ?? []).filter(s => !s.approved && !s.running)
  const mine = (s: Sheet) => !!me.staff_member_id && s.staff_member_id === me.staff_member_id
  const clean = waiting.filter(s => s.clean && !mine(s))
  const approve = async () => {
    setBusy(true)
    const r = await saveFetch('/api/staff/timesheets/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week_start: week, ids: clean.map(s => s.id) }) })
    setBusy(false)
    if (r.ok) { const j = await r.json() as { approved: number; held: number }; say(`${j.approved} approved${j.held ? `, ${j.held} left for a closer look` : ''}.`); void load() }
  }
  return (
    <section style={card} aria-label="Timesheets">
      <b style={{ fontSize: 16 }}>Timesheets</b>
      <div style={{ display: 'flex', gap: 8, margin: '10px 0' }}>
        <button type="button" style={btn(week === me.this_week)} onClick={() => setWeek(me.this_week)}>This week</button>
        <button type="button" style={btn(week !== me.this_week)} onClick={() => setWeek(addDaysYmd(me.this_week, -7))}>Last week</button>
      </div>
      {!d ? <p style={{ color: T.muted, fontSize: 14.5 }}>Loading…</p> : !waiting.length ? <p style={{ color: T.muted, fontSize: 14.5 }}>Nothing is waiting.</p> : <>
        {clean.length > 0 && <button type="button" disabled={busy} style={{ ...btn(true), width: '100%', marginBottom: 8 }} onClick={() => void approve()}>{busy ? 'Approving…' : `Approve ${clean.length} with nothing wrong`}</button>}
        {waiting.map(s => (
          <div key={s.id} style={{ padding: '9px 0', borderTop: '1px solid ' + T.line, fontSize: 14.5, lineHeight: 1.45 }}>
            <b>{s.name}</b> · {formatAuDate(s.date)} · {s.from}{s.to ? ` to ${s.to}` : ''}{s.hours != null ? ` · ${s.hours} h` : ''}{money(s.pay_cents) ? ` · ${money(s.pay_cents)}` : ''}
            {mine(s) ? <div style={{ color: T.muted }}>This is yours. The owner approves it.</div> : s.issues.map(i => <div key={i.text} style={{ color: T.amber }}>• {i.text}</div>)}
          </div>
        ))}
        {waiting.some(s => !s.clean && !mine(s)) && <p style={{ color: T.muted, fontSize: 14, margin: '8px 0 0' }}>The ones with a note need the time fixed first. Ask the owner if you cannot tell what happened.</p>}
      </>}
    </section>
  )
}

function LeaveList({ me, say }: { me: Me; say: (s: string) => void }) {
  const [rows, setRows] = useState<Leave[] | null>(null), [busy, setBusy] = useState('')
  const load = useCallback(async () => { const r = await fetch('/api/staff/leave/calendar'); setRows(r.ok ? ((await r.json()) as { leave: Leave[] }).leave.filter(l => l.status === 'pending') : []) }, [])
  useEffect(() => { void load() }, [load])
  const decide = async (l: Leave, status: 'approved' | 'declined') => {
    setBusy(l.id)
    const r = await saveFetch(`/api/staff/leave/${l.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
    setBusy('')
    if (r.ok) { say(`${l.name}'s leave was ${status}.`); void load() }
  }
  return (
    <section style={card} aria-label="Leave requests">
      <b style={{ fontSize: 16 }}>Leave requests</b>
      {!rows ? <p style={{ color: T.muted, fontSize: 14.5 }}>Loading…</p> : !rows.length ? <p style={{ color: T.muted, fontSize: 14.5 }}>Nobody is waiting on an answer.</p> : rows.map(l => (
        <div key={l.id} style={{ padding: '10px 0', borderTop: '1px solid ' + T.line, fontSize: 14.5, lineHeight: 1.45, marginTop: 8 }}>
          <b>{l.name}</b> · {l.leave_type.replace(/_/g, ' ')} · {formatAuDate(l.start_date)} to {formatAuDate(l.end_date)}
          {l.warnings.map(w => <div key={w} style={{ color: T.amber }}>• {w}</div>)}
          {me.staff_member_id && l.staff_id === me.staff_member_id ? <div style={{ color: T.muted }}>This is yours. The owner decides it.</div> : (
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button type="button" disabled={busy === l.id} style={{ ...btn(true), flex: 1 }} onClick={() => void decide(l, 'approved')}>Approve</button>
              <button type="button" disabled={busy === l.id} style={{ ...btn(), flex: 1 }} onClick={() => void decide(l, 'declined')}>Decline</button>
            </div>
          )}
        </div>
      ))}
    </section>
  )
}

function Roster({ me, say, showCost }: { me: Me; say: (s: string) => void; showCost: boolean }) {
  const [week, setWeek] = useState(me.this_week), [shifts, setShifts] = useState<Shift[] | null>(null), [published, setPublished] = useState(false), [waiting, setWaiting] = useState(false), [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false)
  const [f, setF] = useState({ who: '', day: '', from: '09:00', to: '15:00' })
  const loaded = useRef<Shift[] | null>(null)   // TEAM-7 — the week as it was read, sent with a save so nobody else's change is saved over
  const load = useCallback(async () => {
    const r = await fetch(`/api/staff/roster?week_start=${week}`)
    const j = r.ok ? await r.json() as { shifts: Shift[]; roster: { published?: boolean; status?: string } | null; waiting?: unknown } : { shifts: [], roster: null, waiting: null }
    loaded.current = r.ok ? j.shifts ?? [] : null
    setShifts(j.shifts ?? []); setPublished(!!j.roster && (j.roster.published === true || j.roster.status === 'published')); setWaiting(!!j.waiting); setDirty(false)
  }, [week])
  useEffect(() => { setShifts(null); void load() }, [load])
  const days = Array.from({ length: 7 }, (_, i) => addDaysYmd(week, i))
  const add = () => {
    const p = me.team.find(t => t.id === f.who)
    if (!p || !f.day || f.to === f.from) return
    setShifts(s => [...(s ?? []), { id: 'm' + Date.now().toString(36), staff_member_id: p.id, staff_name: p.name, start_time: `${f.day}T${f.from}:00`, end_time: `${finishDay(f.day, f.from, f.to)}T${f.to}:00`, break_minutes: 0, role: p.position, cost_cents: null }]); setDirty(true)
  }
  const send = async (publish: boolean) => {
    setBusy(true)
    const r = await saveFetch(publish ? '/api/staff/roster/publish' : '/api/staff/roster', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week_start: week, shifts, status: 'draft', replace: true, base: loaded.current ?? undefined }) })
    setBusy(false)
    if (r.ok) { say(publish ? 'Published. People whose shifts are new or moved have been told.' : published ? 'Saved. Staff still see the week as it was until you publish.' : 'Saved as a draft. Staff cannot see it until it is published.'); void load() }
  }
  return (
    <section style={card} aria-label="Roster">
      <b style={{ fontSize: 16 }}>Roster</b>
      <div style={{ display: 'flex', gap: 8, margin: '10px 0' }}>
        <button type="button" style={btn(week === me.this_week)} onClick={() => setWeek(me.this_week)}>This week</button>
        <button type="button" style={btn(week !== me.this_week)} onClick={() => setWeek(addDaysYmd(me.this_week, 7))}>Next week</button>
      </div>
      {!shifts ? <p style={{ color: T.muted, fontSize: 14.5 }}>Loading…</p> : <>
        <p style={{ fontSize: 14.5, color: T.muted, margin: '0 0 6px' }}>{published ? waiting ? 'Published. There are saved changes staff do not see yet: publish to show them.' : 'Published: staff can see this week.' : 'Draft: staff cannot see this week yet.'}{dirty ? ' You have changes that are not saved.' : ''}</p>
        {days.map(day => {
          const on = shifts.filter(s => s.start_time.slice(0, 10) === day).sort((a, b) => a.start_time.localeCompare(b.start_time))
          return (
            <div key={day} style={{ padding: '8px 0', borderTop: '1px solid ' + T.line, fontSize: 14.5 }}>
              <b>{new Date(day + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</b>
              {!on.length && <span style={{ color: T.muted }}> · nobody on</span>}
              {on.map(s => (
                <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, minHeight: 44 }}>
                  <span>{s.staff_name} · {hhmm(s.start_time)} to {hhmm(s.end_time)}{showCost && money(s.cost_cents) ? ` · ${money(s.cost_cents)}` : ''}</span>
                  <button type="button" aria-label={`Take ${s.staff_name} off ${day}`} style={{ ...btn(), minWidth: 44, padding: '0 10px' }} onClick={() => { setShifts(x => (x ?? []).filter(y => y.id !== s.id)); setDirty(true) }}>Remove</button>
                </div>
              ))}
            </div>
          )
        })}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 8, marginTop: 10 }}>
          <label style={{ minWidth: 0, fontSize: 14, color: T.muted, gridColumn: '1 / -1' }}>Add a shift for<select value={f.who} onChange={e => setF(v => ({ ...v, who: e.target.value }))} style={{ ...field, marginTop: 4 }}><option value="">Pick someone</option>{me.team.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <label style={{ minWidth: 0, fontSize: 14, color: T.muted, gridColumn: '1 / -1' }}>Day<select value={f.day} onChange={e => setF(v => ({ ...v, day: e.target.value }))} style={{ ...field, marginTop: 4 }}><option value="">Pick a day</option>{days.map(x => <option key={x} value={x}>{formatAuDate(x)}</option>)}</select></label>
          <label style={{ minWidth: 0, fontSize: 14, color: T.muted }}>From<input type="time" value={f.from} onChange={e => setF(v => ({ ...v, from: e.target.value }))} style={{ ...field, marginTop: 4 }} /></label>
          <label style={{ minWidth: 0, fontSize: 14, color: T.muted }}>To<input type="time" value={f.to} onChange={e => setF(v => ({ ...v, to: e.target.value }))} style={{ ...field, marginTop: 4 }} /></label>
          <button type="button" disabled={!f.who || !f.day || f.to === f.from} style={{ ...btn(), gridColumn: '1 / -1' }} onClick={add}>Add this shift</button>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <button type="button" disabled={busy || !dirty} style={{ ...btn(), flex: 1, opacity: dirty ? 1 : 0.55 }} onClick={() => void send(false)}>Save</button>
          <button type="button" disabled={busy || !shifts.length} style={{ ...btn(true), flex: 1 }} onClick={() => void send(true)}>{busy ? 'Working…' : 'Publish'}</button>
        </div>
      </>}
    </section>
  )
}

function Pay({ say }: { say: (s: string) => void }) {
  const [runs, setRuns] = useState<Run[] | null>(null), [f, setF] = useState({ period_start: '', period_end: '' }), [busy, setBusy] = useState(false)
  const load = useCallback(async () => { const r = await fetch('/api/staff/payroll'); setRuns(r.ok ? ((await r.json()) as { runs: Run[] }).runs : []) }, [])
  useEffect(() => { void load() }, [load])
  const post = async (url: string, body: Record<string, unknown>, ok: string) => { setBusy(true); const r = await saveFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); setBusy(false); if (r.ok) { say(ok); void load() } }
  return (
    <section style={card} aria-label="Pay runs">
      <b style={{ fontSize: 16 }}>Pay runs</b>
      <p style={{ fontSize: 14.5, color: T.muted, lineHeight: 1.5, margin: '6px 0 10px' }}>A pay run adds up approved timesheets at the rates on file. You cannot change a rate here.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 8 }}>
        <label style={{ minWidth: 0, fontSize: 14, color: T.muted }}>First day<input type="date" value={f.period_start} onChange={e => setF(v => ({ ...v, period_start: e.target.value }))} style={{ ...field, marginTop: 4 }} /></label>
        <label style={{ minWidth: 0, fontSize: 14, color: T.muted }}>Last day<input type="date" value={f.period_end} min={f.period_start} onChange={e => setF(v => ({ ...v, period_end: e.target.value }))} style={{ ...field, marginTop: 4 }} /></label>
        <button type="button" disabled={busy || !f.period_start || !f.period_end} style={{ ...btn(true), gridColumn: '1 / -1' }} onClick={() => void post('/api/staff/payroll', f, 'Pay run started as a draft. Check it, then approve.')}>Start a pay run</button>
      </div>
      {(runs ?? []).slice(0, 6).map(r => (
        <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '9px 0', borderTop: '1px solid ' + T.line, marginTop: 8, fontSize: 14.5 }}>
          <span>{formatAuDate(r.period_start)} to {formatAuDate(r.period_end)} · {r.staff_count} {r.staff_count === 1 ? 'person' : 'people'}{money(r.total_gross_cents) ? ` · ${money(r.total_gross_cents)}` : ''} · <b style={{ color: r.status === 'approved' ? T.green : T.amber }}>{r.status}</b></span>
          {r.status === 'draft' && <button type="button" disabled={busy} style={btn()} onClick={() => void post('/api/staff/payroll/approve', { run_id: r.id }, 'Pay run approved.')}>Approve</button>}
        </div>
      ))}
      {runs && !runs.length && <p style={{ color: T.muted, fontSize: 14.5, marginTop: 8 }}>No pay runs yet.</p>}
    </section>
  )
}
