'use client'
import { useReader } from '@/lib/query/use-read'
/** TEAM-1 — the week's timesheets, problems first. Clean ones are approved together; the rest say in words what is wrong. */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import type { Checked } from '@/lib/staff/timesheet-check'
import { AskAboutHours } from '@/components/staff-app/HoursQuestions'

interface Review { week_start: string; roster_published: boolean; sheets: Checked[]; clean: string[]; look: string[]; running: number; ahead?: Array<{ staff_member_id: string; text: string }>; rules?: { auto_approve: boolean; tolerance_min: number; can_change: boolean } }
const C = { card: 'var(--bg-surface, #16211b)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,.1))', deep: '#2D5240', amber: '#F2C078', green: '#9AD0B2' }
const btn = (main: boolean): CSSProperties => ({ minHeight: 44, padding: '0 14px', borderRadius: 10, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', background: main ? C.deep : 'transparent', color: main ? '#fff' : C.text, border: main ? '1px solid ' + C.deep : '1px solid rgba(232,237,231,.24)' })
const day = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const field: CSSProperties = { minHeight: 44, borderRadius: 10, border: '1px solid rgba(232,237,231,.2)', background: 'transparent', color: C.text, padding: '6px 10px', fontSize: 16, fontFamily: 'inherit', minWidth: 0, width: '100%', boxSizing: 'border-box' }

export function TimesheetReview({ weekStart, stamp, onChanged }: { weekStart: string; stamp: number; onChanged: () => void }) {
  const [d, setD] = useState<Review | null>(null), [failed, setFailed] = useState(false), [busy, setBusy] = useState(''), [said, setSaid] = useState(''), [fix, setFix] = useState<string | null>(null)
  const want = useRef(weekStart); want.current = weekStart
  const read = useReader()
  const load = useCallback(async () => {
    // A slow answer for a week the owner has already left must not be drawn, or approved, as this one.
    try { const j = await read<Review>(`/api/staff/timesheets/review?week_start=${weekStart}`, { quiet: true }); if (want.current === weekStart) { setD(j); setFailed(false) } } catch { if (want.current === weekStart) setFailed(true) }
  }, [weekStart, read])
  useEffect(() => { setD(null) }, [weekStart])
  useEffect(() => { void load() }, [load, stamp])
  if (failed) return <section style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: 16, marginBottom: 16, color: C.text, fontSize: 14.5 }}>The timesheet check could not run. <button type="button" style={btn(false)} onClick={() => void load()}>Try again</button></section>
  if (!d || !d.sheets.length) return null
  const look = d.look.map(id => d.sheets.find(s => s.id === id)!).filter(Boolean), clean = d.clean.map(id => d.sheets.find(s => s.id === id)!)
  const total = clean.reduce((t, s) => t + (s.pay_cents ?? 0), 0)
  const approve = async (key: string, url: string, method: string, body: unknown, words: (j: { approved?: number; held?: number }) => string) => {
    setBusy(key); setSaid('')
    const r = await saveFetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (r.ok) { setSaid(words(await r.clone().json().catch(() => ({})))); setFix(null); onChanged() }
    await load(); setBusy('')
  }
  return (
    <section aria-label="Timesheet check" style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: '14px 16px', marginBottom: 16, color: C.text }}>
      <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>{look.length ? `${look.length} to look at` : d.clean.length ? 'No problems this week' : 'All approved'}{d.running ? <span style={{ color: C.muted, fontWeight: 400, fontSize: 14 }}>, {d.running} still working</span> : null}</h2>
      {!d.roster_published && <p style={{ margin: '4px 0 0', fontSize: 13.5, color: C.muted, lineHeight: 1.45 }}>No roster was published for this week, so Aria can&apos;t say who was late.</p>}
      {said && <p role="status" style={{ margin: '8px 0 0', fontSize: 14, color: C.green }}>{said}</p>}
      {/* TEAM-3 — overtime before it happens, from hours clocked so far and the published shifts still to come. */}
      {(d.ahead ?? []).map(a => <p key={a.staff_member_id} style={{ margin: '8px 0 0', fontSize: 14, color: C.amber, lineHeight: 1.45 }}>Coming up: {a.text}</p>)}
      <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>
        {look.map(s => (
          <li key={s.id} style={{ padding: '12px 0', borderTop: '1px solid ' + C.line }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 14.5 }}><b>{s.name}</b><span style={{ color: C.muted, textAlign: 'right' }}>{day(s.date)} {s.from}–{s.to ?? '?'}{s.pay_cents !== null ? `, $${(s.pay_cents / 100).toFixed(2)}` : ''}</span></div>
            {s.issues.map(i => <p key={i.kind} style={{ margin: '4px 0 0', fontSize: 14, color: C.amber, lineHeight: 1.45 }}>{i.text}</p>)}
            {(s.history ?? []).map(h => <p key={h} style={{ margin: '4px 0 0', fontSize: 13.5, color: C.muted, lineHeight: 1.45 }}>{h}</p>)}
            {fix === s.id ? <Fix s={s} busy={busy === s.id} onCancel={() => setFix(null)} onSave={(body) => void approve(s.id, `/api/staff/timesheets/${s.id}`, 'PATCH', body, () => 'Times saved.')} />
              : <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>{s.to && <button type="button" disabled={!!busy} style={btn(false)} onClick={() => void approve(s.id, `/api/staff/timesheets/${s.id}`, 'PATCH', { approved: true }, () => `${s.name} approved.`)}>{busy === s.id ? 'Saving…' : 'It’s right, approve'}</button>}<button type="button" style={btn(!s.to)} onClick={() => setFix(s.id)}>{s.to ? 'Fix times' : 'Add finish time'}</button>{/* TEAM-2 — ask the person; they answer in their app. Not offered again while a question is open. */}{s.staff_member_id && !s.issues.some(i => i.kind === 'query' && i.text.endsWith('No answer yet.')) && <AskAboutHours sheetId={s.id} first={s.name.split(' ')[0]} onAsked={() => { setSaid(`Asked ${s.name.split(' ')[0]}. Their answer will show here.`); void load() }} />}</div>}
          </li>
        ))}
      </ul>
      {clean.length > 0 && (
        <div style={{ borderTop: '1px solid ' + C.line, marginTop: look.length ? 0 : 10, paddingTop: 12 }}>
          <button type="button" disabled={!!busy} style={{ ...btn(true), width: '100%' }} onClick={() => void approve('all', '/api/staff/timesheets/review', 'POST', { week_start: weekStart, ids: d.clean }, j => `${j.approved ?? 0} approved.${j.held ? ` ${j.held} changed since you opened this, so they were left.` : ''}`)}>{busy === 'all' ? 'Approving…' : `Approve ${clean.length} clean timesheet${clean.length > 1 ? 's' : ''} ($${(total / 100).toFixed(2)})`}</button>
          <details style={{ marginTop: 6, fontSize: 14, color: C.muted }}><summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer' }}>See them</summary>{clean.map(s => <p key={s.id} style={{ margin: '4px 0', display: 'flex', justifyContent: 'space-between', gap: 10 }}><span>{s.name}, {day(s.date)}</span><span style={{ textAlign: 'right' }}>{s.from}–{s.to}, {s.hours} h, ${((s.pay_cents ?? 0) / 100).toFixed(2)}</span></p>)}</details>
        </div>
      )}
      <p style={{ margin: '10px 0 0', fontSize: 13.5, color: C.muted, lineHeight: 1.45 }}>Pay is each person&apos;s rate with award weekend, evening and holiday rates. Clean means on time, a break where one was due, clocked out, and a pay rate on file.</p>
      {d.rules && <AutoRule rules={d.rules} onSaved={() => void load()} />}
    </section>
  )
}

function Fix({ s, busy, onSave, onCancel }: { s: Checked; busy: boolean; onSave: (b: Record<string, unknown>) => void; onCancel: () => void }) {
  const [from, setFrom] = useState(s.from), [to, setTo] = useState(s.to ?? s.planned?.slice(-5) ?? ''), [brk, setBrk] = useState('')
  const next = new Date(Date.parse(s.date + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10)
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
        <label style={{ fontSize: 13.5, color: C.muted }}>Start<input type="time" value={from} onChange={e => setFrom(e.target.value)} style={field} /></label>
        <label style={{ fontSize: 13.5, color: C.muted }}>Finish<input type="time" value={to} onChange={e => setTo(e.target.value)} style={field} /></label>
        <label style={{ fontSize: 13.5, color: C.muted }}>Break, min<input inputMode="numeric" value={brk} placeholder="same" onChange={e => setBrk(e.target.value.replace(/\D/g, ''))} style={field} /></label>
      </div>
      {/* A finish at or before the start is after midnight. No zone is sent: the server reads it as the venue's time. */}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}><button type="button" disabled={!from || !to || busy} style={btn(true)} onClick={() => onSave({ clock_in: `${s.date}T${from}:00`, clock_out: `${to <= from ? next : s.date}T${to}:00`, ...(brk ? { break_minutes: Number(brk) } : {}) })}>{busy ? 'Saving…' : 'Save times'}</button><button type="button" style={btn(false)} onClick={onCancel}>Cancel</button></div>
    </div>
  )
}

/** TEAM-3 — the owner's rule: clean timesheets approve themselves overnight, inside a tolerance the owner picks. Off until switched on. */
function AutoRule({ rules, onSaved }: { rules: { auto_approve: boolean; tolerance_min: number; can_change: boolean }; onSaved: () => void }) {
  const [on, setOn] = useState(rules.auto_approve), [tol, setTol] = useState(rules.tolerance_min || 10), [busy, setBusy] = useState(false)
  const save = async (nextOn: boolean, nextTol: number) => {
    setBusy(true); setOn(nextOn); setTol(nextTol)
    const r = await saveFetch('/api/staff/timesheets/rules', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ auto_approve: nextOn, tolerance_min: nextTol }) })
    setBusy(false)
    if (r.ok) onSaved(); else { setOn(rules.auto_approve); setTol(rules.tolerance_min || 10) }
  }
  if (!rules.can_change) return rules.auto_approve ? <p style={{ margin: '10px 0 0', fontSize: 13.5, color: C.muted, lineHeight: 1.45 }}>The owner&apos;s rule approves timesheets within {rules.tolerance_min} minutes of the roster overnight.</p> : null
  return (
    <div style={{ borderTop: '1px solid ' + C.line, marginTop: 12, paddingTop: 10 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 14.5, cursor: 'pointer' }}>
        <input type="checkbox" role="switch" checked={on} disabled={busy} onChange={e => void save(e.target.checked, tol)} style={{ width: 22, height: 22, accentColor: C.deep, flexShrink: 0 }} />
        <span>Approve clean timesheets by themselves overnight</span>
      </label>
      {on && <label style={{ display: 'block', fontSize: 14, color: C.muted, marginTop: 4 }}>Counts as on time within
        <select value={tol} disabled={busy} onChange={e => void save(true, Number(e.target.value))} style={{ ...field, width: 'auto', marginLeft: 8 }}>{[5, 10, 15, 20, 30].map(m => <option key={m} value={m} style={{ color: '#111' }}>{m} minutes</option>)}</select>
      </label>}
      <p style={{ margin: '6px 0 0', fontSize: 13.5, color: C.muted, lineHeight: 1.45 }}>Only a timesheet that matches a published shift, with its break and a pay rate, an hour after it finished. The hours approved are the hours clocked, never trimmed to the roster. Overtime, missed breaks and anything typed in later still wait for you.</p>
    </div>
  )
}
