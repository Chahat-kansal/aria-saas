'use client'
/**
 * TEAM-7 (bars 22 and 23) — the timecard: one person, one week, on one screen. Each day shows the rostered shift beside the
 * clock in, out, break, the day's total and its pay by type; under it the week by pay type, leave balances, and every change
 * that was made. A clock time is added or fixed in place, and a day of leave is added in place, each with a reason.
 * A laptop gets a grid; a phone gets the same content as one card a day; paper gets one page.
 * Names for the bar checks are in scripts/team-bars/CONTRACT.md. Every figure is the server's (timesheet-card-load.ts).
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { addDaysYmd } from '@/lib/date-au'
import { hoursWords, LEAVE_WORDS, LINE_WORDS, money, type CardDay, type CardLine, type CardSheet, type Timecard as Card } from '@/lib/staff/timesheet-card'

const C = { card: 'var(--bg-surface, #16211b)', raised: 'var(--bg-elevated, #1A2620)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,.12))', deep: 'var(--team-accent, #2D5240)', amber: 'var(--team-warn, #F2C078)', green: 'var(--team-ok, #9AD0B2)' }
const btn = (main = false): CSSProperties => ({ minHeight: 36, padding: '0 12px', borderRadius: 8, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', background: main ? C.deep : 'transparent', color: main ? 'var(--team-on-accent, #fff)' : C.text, border: main ? '1px solid ' + C.deep : '1px solid var(--divider, rgba(232,237,231,.24))', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', whiteSpace: 'nowrap' })
const field: CSSProperties = { minHeight: 40, borderRadius: 8, border: '1px solid var(--divider, rgba(232,237,231,.24))', background: 'var(--team-field, transparent)', color: C.text, padding: '4px 8px', fontSize: 16, fontFamily: 'inherit', minWidth: 0, width: '100%', boxSizing: 'border-box' }
const dayName = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const longDay = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const hrs = (h: number | null) => (h == null ? 'unknown' : `${+h.toFixed(2)} h`)
const known = (v: number | null | undefined, hidden: boolean) => (v == null ? (hidden ? 'hidden' : 'unknown') : String(v))

/** One line of pay by type. The reason is always in the element; `wide` shows it, otherwise it is kept for screen readers and on hover. */
function PayLine({ l, day, seesPay, wide }: { l: CardLine; day?: string; seesPay: boolean; wide?: boolean }) {
  const name = l.type === 'leave' ? 'Leave' : LINE_WORDS[l.type] ?? l.type
  return (
    <span data-testid="pay-line" data-type={l.type} {...(day ? { 'data-day': day } : {})} data-hours={known(l.hours, false)} data-rate-cents={known(l.pay_rate_cents, !seesPay)} data-cents={known(l.pay_cents, !seesPay)} title={l.reason}
      className={wide ? 'tc-line tc-line-wide' : 'tc-line'}>
      <b style={{ fontWeight: 600 }}>{name}</b> {hrs(l.hours)}{seesPay ? (l.pay_cents != null ? ` · ${money(l.pay_cents)}` : l.type === 'leave' ? '' : ' · pay unknown') : ''}
      {seesPay && wide && l.pay_rate_cents != null ? <span style={{ color: C.muted }}> at {money(Math.round(l.pay_rate_cents))} an hour</span> : null}
      <span className={wide ? 'tc-reason' : 'tc-reason tc-quiet'}> {l.reason}</span>
    </span>
  )
}

export function Timecard({ staffId: firstStaff, week: firstWeek, base = '/dashboard/staff/timecard', onGo, onClose }: { /** Beside the roster: the roster owns who and which week, so asking for another is passed to it. */ onGo?: (staffId: string, week: string) => void; /** Beside the roster: put it away. */ onClose?: () => void; staffId: string; week: string; /** The page this card sits on: its address keeps the person and the week. */ base?: string }) {
  const [staffId, setStaffId] = useState(firstStaff), [week, setWeek] = useState(firstWeek)
  const [d, setD] = useState<Card | null>(null), [failed, setFailed] = useState(''), [said, setSaid] = useState(''), [busy, setBusy] = useState('')
  const [edit, setEdit] = useState<{ day: string; sheet: string | 'new' } | null>(null), [leaveDay, setLeaveDay] = useState<string | null>(null), [fixDay, setFixDay] = useState<string | null>(null), [fixNo, setFixNo] = useState('')
  const read = useReader(), want = useRef(''); want.current = staffId + week
  const load = useCallback(async () => {
    const key = staffId + week
    try { const j = await read<Card>(`/api/staff/timesheets/timecard?week_start=${week}&staff=${staffId}`, { quiet: true }); if (want.current === key) { setD(j); setFailed('') } }
    catch (e) { if (want.current === key) setFailed(e instanceof Error && e.message ? e.message : 'The timecard could not be loaded.') }
  }, [staffId, week, read])
  useEffect(() => { setD(null); setEdit(null); setLeaveDay(null); setFixDay(null); setFixNo(''); void load() }, [load])
  // The address always says who and which week, so a link to here, or back from the roster, lands on the same card.
  const go = (nextStaff: string, nextWeek: string) => { if (onGo) { onGo(nextStaff, nextWeek); return } setStaffId(nextStaff); setWeek(nextWeek); setSaid(''); window.history.replaceState(null, '', `${base}?staff=${nextStaff}&week=${nextWeek}`) }

  const send = async (key: string, url: string, method: string, body: unknown, ok: string) => {
    setBusy(key); setSaid('')
    const r = await saveFetch(url, { inline: true, method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.clone().json().catch(() => null) as { error?: string; approved?: number } | null
    if (r.ok) { setSaid(typeof j?.approved === 'number' ? `${j.approved} approved.` : ok); setEdit(null); setLeaveDay(null) } else setSaid(j?.error ?? `That was not saved (${r.status}).`)
    await load(); setBusy('')
    return r.ok
  }

  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setFixDay(null); setFixNo('') } }; window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc) }, [])
  const list = '/dashboard/staff/timesheets'
  /** A correction to a closed day. The server's own refusal is shown beside the form, so what was typed stays. */
  const correct = async (day: string, body: Record<string, unknown>) => {
    setBusy(day); setSaid(''); setFixNo('')
    const r = await saveFetch('/api/staff/timesheets/corrections', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, staff_member_id: staffId, date: day }) })
    const j = await r.clone().json().catch(() => null) as { error?: string } | null
    if (r.ok) { setSaid('Correction saved. It goes into the next pay run.'); setFixDay(null); await load() } else setFixNo(j?.error ?? `That was not saved (${r.status}).`)
    setBusy('')
  }

  if (failed) return <section data-testid="timecard-failed" style={{ background: C.card, borderRadius: 12, padding: 16, color: C.text, fontSize: 15 }}>{failed} <button type="button" style={btn()} onClick={() => void load()}>Try again</button> <a href={`${list}?week=${week}`} style={btn()}>Back to the week</a></section>
  if (!d) return <section style={{ background: C.card, borderRadius: 12, padding: 16, color: C.muted, fontSize: 15 }}>Loading the timecard…</section>
  const seesPay = d.sees_pay, to = d.to

  return (
    <section data-testid="timecard" data-staff-id={d.staff.id} data-from={d.from} data-to={d.to} {...(d.locked ? { 'data-locked': 'true' } : {})} {...(d.confirmed ? { 'data-confirmed': 'true' } : {})} aria-label={`Timecard for ${d.staff.name}`} className={onGo ? 'tc tc-side' : 'tc'} style={{ color: C.text }}>
      <style>{CSS}</style>
      <header className="tc-head">
        <div style={{ minWidth: 0 }}>
          <a className="tc-noprint" href={`${list}?week=${week}`} style={{ color: C.green, fontSize: 14 }}>← Everyone this week</a>
          <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0, lineHeight: 1.2 }}>{d.staff.name} <span style={{ fontSize: 14, fontWeight: 400, color: C.muted }}>{[d.staff.position, d.staff.employment_type?.replace('_', ' ')].filter(Boolean).join(', ')}</span></h1>
          <div style={{ fontSize: 14, color: C.muted }}>Week of {longDay(d.from)} to {longDay(to)}{d.roster_published ? '' : ' · no roster was published for this week'}</div>
          {(d.locked || d.confirmed || d.state === 'approved') && <div data-testid="timecard-status" style={{ fontSize: 14, color: C.green }}>{[d.confirmed ? `Confirmed by ${d.staff.name.split(' ')[0]}` : '', d.state === 'approved' ? 'Approved' : '', d.locked ? 'Closed and locked: a fix is a correction, paid in the next pay run' : '', d.paid ? 'Paid' : ''].filter(Boolean).join(' · ')}</div>}
        </div>
        <div className="tc-tools tc-noprint">
          <button type="button" data-testid="timecard-prev" disabled={!d.prev} title={d.prev ? d.prev.name : 'This is the first person'} style={btn()} onClick={() => d.prev && go(d.prev.id, week)}>‹ {d.prev ? d.prev.name.split(' ')[0] : 'First'}</button>
          <button type="button" data-testid="timecard-next" disabled={!d.next} title={d.next ? d.next.name : 'This is the last person'} style={btn()} onClick={() => d.next && go(d.next.id, week)}>{d.next ? d.next.name.split(' ')[0] : 'Last'} ›</button>
          <button type="button" data-testid="timecard-week-prev" aria-label="The week before" style={btn()} onClick={() => go(staffId, addDaysYmd(d.from, -7))}>‹ Week</button>
          <button type="button" data-testid="timecard-week-next" aria-label="The week after" style={btn()} onClick={() => go(staffId, addDaysYmd(d.from, 7))}>Week ›</button>
          {onGo ? <button type="button" data-testid="split-close" style={btn()} onClick={onClose}>Close</button> : <>
            <a data-testid="timecard-to-roster" href={`/dashboard/staff/roster?week=${d.from}&person=${d.staff.id}`} style={btn()}>Roster</a>
            <a data-testid="split-open" className="tc-beside" title="The roster and this card side by side" href={`/dashboard/staff/roster?week=${d.from}&person=${d.staff.id}&split=1`} style={btn()}>Beside the roster</a></>}
          <button type="button" data-testid="timecard-print" style={btn()} onClick={() => window.print()}>Print</button>
          <button type="button" data-testid="timecard-approve" data-state={d.state === 'approved' ? 'approved' : 'waiting'} disabled={!d.clean_ids.length || !!busy} style={btn(d.clean_ids.length > 0)}
            onClick={() => void send('approve', '/api/staff/timesheets/review', 'POST', { week_start: d.from, ids: d.clean_ids }, 'Approved.')}>
            {d.state === 'approved' ? 'All approved' : d.clean_ids.length ? `Approve ${d.clean_ids.length} clean` : d.state === 'none' ? 'Nothing to approve' : 'Fix first, then approve'}
          </button>
        </div>
      </header>
      {said && <p role="status" style={{ margin: '4px 0', fontSize: 14, color: C.green }}>{said}</p>}

      <div className="tc-grid" role="table" aria-label="The week, day by day">
        <div className="tc-row tc-labels" role="row">{['Day', 'Rostered', 'In', 'Out', 'Break', 'Total', 'Pay by type', ''].map(h => <span key={h} role="columnheader">{h}</span>)}</div>
        {d.days.map(day => <Day key={day.day} day={day} seesPay={seesPay} busy={busy}
          editing={edit?.day === day.day ? edit.sheet : null} leaving={leaveDay === day.day}
          locked={!!d.locked || d.paid} canCorrect={!!d.is_owner} correcting={fixDay === day.day} refusedWords={fixDay === day.day ? fixNo : ''} onCorrect={open => { setFixNo(''); setFixDay(open ? day.day : null) }} onSaveCorrection={body => correct(day.day, body)}
          onEdit={sheet => { setLeaveDay(null); setEdit(sheet ? { day: day.day, sheet } : null) }} onLeave={open => { setEdit(null); setLeaveDay(open ? day.day : null) }}
          onSaveTimes={(sheet, body) => send(day.day, sheet === 'new' ? '/api/staff/timesheets' : `/api/staff/timesheets/${sheet}`, sheet === 'new' ? 'POST' : 'PATCH', sheet === 'new' ? { ...body, staff_member_id: d.staff.id, notes: body.reason } : body, 'Times saved.')}
          onSaveLeave={body => send(day.day, '/api/staff/leave', 'POST', { ...body, staff_id: d.staff.id, staff_name: d.staff.name }, 'Leave added.')} />)}
      </div>

      <div className="tc-under">
        <div className="tc-box">
          <h2>This week by pay type</h2>
          {d.totals.length === 0 ? <p className="tc-none">No hours or leave this week.</p> : <div className="tc-totals">{d.totals.map((l, i) => <PayLine key={l.type + i} l={l} seesPay={seesPay} wide />)}</div>}
          <p data-testid="timecard-week-total" data-hours={d.total_hours.toFixed(2)} style={{ margin: '6px 0 0', fontSize: 14 }}><b>{hoursWords(d.total_hours)} worked</b> ({d.total_hours} h){seesPay ? (d.pay_cents != null ? <> · <b>{money(d.pay_cents)}</b> for the hours</> : d.state === 'none' ? '' : ' · pay unknown for at least one day') : ' · you are not shown pay'}</p>
        </div>
        <div className="tc-box">
          <h2>Leave balances</h2>
          {d.balances.length === 0 ? <p className="tc-none">No balance has been set for this person (Leave, Balances).</p> : d.balances.map(b => (
            <p key={b.leave_type} data-testid="timecard-balance" data-leave-type={b.leave_type} data-days={+b.days.toFixed(2)} data-hours={b.hours == null ? 'unknown' : b.hours} style={{ margin: '0 0 4px', fontSize: 14 }}>
              <b>{LEAVE_WORDS[b.leave_type] ?? b.leave_type}</b>: {+b.days.toFixed(2)} days{b.hours != null ? ` (${b.hours} h)` : ' (hours unknown: their usual day length is not set)'}
            </p>
          ))}
        </div>
        <div className="tc-box tc-history">
          <h2>Every change</h2>
          {d.corrections.map(c => <p key={c.id} data-testid="correction-row" data-day={c.day} data-old={c.old} data-new={c.now} style={{ margin: '0 0 4px', fontSize: 14, lineHeight: 1.4 }}><span style={{ color: C.amber }}>Correction, {dayName(c.day)}:</span> {c.text}{seesPay && c.pay_cents != null ? ` Difference in pay: ${c.pay_cents < 0 ? '−' : ''}${money(Math.abs(c.pay_cents))}.` : ''}</p>)}
          {d.history.length === 0 && d.corrections.length > 0 ? null : d.history.length === 0 ? <p className="tc-none">Nothing on this week has been changed after the clock.</p> : d.history.map((h, i) => <p key={i} data-testid="timecard-history-row" style={{ margin: '0 0 4px', fontSize: 14, lineHeight: 1.4 }}><span style={{ color: C.muted }}>{dayName(h.day)}:</span> {h.text}</p>)}
        </div>
      </div>
    </section>
  )
}

function Day({ day, seesPay, busy, editing, leaving, locked, canCorrect, correcting, refusedWords, onCorrect, onSaveCorrection, onEdit, onLeave, onSaveTimes, onSaveLeave }: {
  locked: boolean; canCorrect: boolean; correcting: boolean; refusedWords: string; onCorrect: (open: boolean) => void; onSaveCorrection: (body: Record<string, unknown>) => Promise<void>
  day: CardDay; seesPay: boolean; busy: string; editing: string | null; leaving: boolean
  onEdit: (sheet: string | null) => void; onLeave: (open: boolean) => void
  onSaveTimes: (sheet: string, body: Record<string, unknown>) => Promise<boolean>; onSaveLeave: (body: Record<string, unknown>) => Promise<boolean>
}) {
  const first = day.sheets[0], target = day.sheets.find(s => !s.locked_why) ?? null
  const cell = (label: string, body: React.ReactNode) => <span role="cell"><span className="tc-lab">{label} </span>{body}</span>
  const each = (testid: string, value: (s: CardSheet) => string, words: (s: CardSheet) => string) => day.sheets.length
    ? day.sheets.map(s => <span key={s.id} data-testid={testid} data-value={value(s)} className="tc-stack">{words(s)}</span>)
    : <span data-testid={testid} data-value="" className="tc-none">none</span>
  return (
    <>
      <div data-testid="timecard-day" data-day={day.day} className="tc-row" role="row">
        {cell('', <b>{dayName(day.day)}</b>)}
        {cell('Rostered', day.rostered.length
          ? day.rostered.map((r, i) => <span key={i} data-testid="timecard-rostered" data-value={`${r.start}-${r.end}`} className="tc-stack">{r.start} to {r.end}{r.break_min ? `, ${r.break_min} min break` : ''}</span>)
          : <span data-testid="timecard-rostered" data-value="" className="tc-none">{day.leave.length ? 'on leave' : 'not rostered'}</span>)}
        {cell('In', each('timecard-in', s => s.in, s => s.in))}
        {cell('Out', each('timecard-out', s => s.out ?? '', s => s.out ?? (s.running ? 'still working' : 'no clock-out')))}
        {cell('Break', each('timecard-break', s => String(s.break_min), s => `${s.break_min} min`))}
        {cell('Total', <span data-testid="timecard-total" data-value={day.total_hours.toFixed(2)}>{day.sheets.length ? `${hoursWords(day.total_hours)} (${day.total_hours} h)` : day.leave.length ? '' : <span className="tc-none">none</span>}</span>)}
        {cell('Pay by type', <span className="tc-lines">
          {day.lines.map((l, i) => <PayLine key={l.type + i} l={l} day={day.day} seesPay={seesPay} />)}
          {day.sheets.flatMap(s => s.issues).slice(0, 2).map((t, i) => <span key={'i' + i} className="tc-issue">{t}</span>)}
          {!day.lines.length && !day.sheets.length && !day.leave.length && <span className="tc-none">nothing</span>}
        </span>)}
        <span role="cell" className="tc-acts tc-noprint">
          {locked && canCorrect && <button type="button" data-testid="timecard-correct" data-day={day.day} style={btn()} aria-expanded={correcting} onClick={() => onCorrect(true)}>Correct</button>}
          {!locked && <><button type="button" data-testid="timecard-edit" data-day={day.day} style={btn()} aria-expanded={!!editing} onClick={() => onEdit(editing ? null : (target?.id ?? (first ? first.id : 'new')))}>{day.sheets.length ? 'Fix' : 'Add'}</button>
          <button type="button" data-testid="timecard-add-leave" data-day={day.day} style={btn()} aria-expanded={leaving} onClick={() => onLeave(!leaving)}>Leave</button></>}
        </span>
      </div>
      {editing && <TimesForm day={day} sheetId={editing} busy={busy === day.day} onPick={onEdit} onCancel={() => onEdit(null)} onSave={onSaveTimes} />}
      {correcting && <CorrectForm day={day} busy={busy === day.day} refusedWords={refusedWords} onCancel={() => onCorrect(false)} onSave={onSaveCorrection} />}
      {leaving && <LeaveForm day={day.day} busy={busy === day.day} onCancel={() => onLeave(false)} onSave={onSaveLeave} />}
    </>
  )
}

/** Add or fix one clock entry of a day. The reason is needed before it can be saved, and is kept with the change. */
function TimesForm({ day, sheetId, busy, onPick, onCancel, onSave }: { day: CardDay; sheetId: string; busy: boolean; onPick: (s: string) => void; onCancel: () => void; onSave: (sheet: string, body: Record<string, unknown>) => Promise<boolean> }) {
  const s = day.sheets.find(x => x.id === sheetId) ?? null, plan = day.rostered[0]
  const [from, setFrom] = useState(s?.in ?? plan?.start ?? ''), [to, setTo] = useState(s?.out ?? plan?.end ?? ''), [brk, setBrk] = useState(String(s?.break_min ?? plan?.break_min ?? 0)), [why, setWhy] = useState('')
  useEffect(() => { setFrom(s?.in ?? plan?.start ?? ''); setTo(s?.out ?? plan?.end ?? ''); setBrk(String(s?.break_min ?? plan?.break_min ?? 0)) }, [sheetId]) // eslint-disable-line react-hooks/exhaustive-deps -- only when another entry is picked
  const next = addDaysYmd(day.day, 1)
  if (s?.locked_why) return (
    <div className="tc-form" data-testid="timecard-refused"><p style={{ margin: 0, fontSize: 14 }}>{s.locked_why}</p><div style={{ display: 'flex', gap: 8 }}>{day.sheets.length > 1 && day.sheets.filter(x => x.id !== s.id).map(x => <button key={x.id} type="button" style={btn()} onClick={() => onPick(x.id)}>The {x.in} entry</button>)}<button type="button" style={btn()} onClick={() => onPick('new')}>Add another entry</button><button type="button" style={btn()} onClick={onCancel}>Close</button></div></div>
  )
  return (
    <div className="tc-form">
      <b style={{ fontSize: 14 }}>{s ? `Fix the ${s.in} entry on ${dayName(day.day)}` : `Add hours for ${dayName(day.day)}`}{!s && plan ? ' (starting from the rostered times)' : ''}</b>
      <div className="tc-form-fields">
        <label>In<input data-testid="timecard-edit-in" type="time" value={from} onChange={e => setFrom(e.target.value)} style={field} /></label>
        <label>Out<input data-testid="timecard-edit-out" type="time" value={to} onChange={e => setTo(e.target.value)} style={field} /></label>
        <label>Break, minutes<input data-testid="timecard-edit-break" inputMode="numeric" value={brk} onChange={e => setBrk(e.target.value.replace(/\D/g, ''))} style={field} /></label>
        <label className="tc-form-why">Why (kept with the change)<input data-testid="timecard-edit-reason" value={why} onChange={e => setWhy(e.target.value)} placeholder="For example: forgot to clock out" style={field} /></label>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" data-testid="timecard-edit-save" disabled={!from || !to || !why.trim() || busy} style={btn(true)}
          onClick={() => void onSave(s ? s.id : 'new', { clock_in: `${day.day}T${from}:00`, clock_out: `${to <= from ? next : day.day}T${to}:00`, break_minutes: Number(brk) || 0, reason: why.trim() })}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" style={btn()} onClick={onCancel}>Cancel</button>
        {s && <button type="button" style={btn()} onClick={() => onPick('new')}>Add another entry instead</button>}
        {!why.trim() && <span style={{ fontSize: 14, color: C.muted }}>Say why before saving.</span>}
      </div>
    </div>
  )
}

/** Job 9 — a fix to a closed day. The closed times stay as they are; this sits beside them and is paid in the next pay run. The server refuses one with no reason. */
function CorrectForm({ day, busy, refusedWords, onCancel, onSave }: { day: CardDay; busy: boolean; refusedWords: string; onCancel: () => void; onSave: (body: Record<string, unknown>) => Promise<void> }) {
  const [sheet, setSheet] = useState(day.sheets[0]?.id ?? ''), s = day.sheets.find(x => x.id === sheet) ?? null
  const [from, setFrom] = useState(s?.in ?? day.rostered[0]?.start ?? ''), [to, setTo] = useState(s?.out ?? day.rostered[0]?.end ?? ''), [brk, setBrk] = useState(String(s?.break_min ?? 0)), [why, setWhy] = useState('')
  const pick = (id: string) => { const x = day.sheets.find(q => q.id === id); setSheet(id); if (x) { setFrom(x.in); setTo(x.out ?? ''); setBrk(String(x.break_min)) } }
  return (
    <div className="tc-form">
      <b style={{ fontSize: 14 }}>{s ? `Correct the ${s.in} to ${s.out} entry on ${dayName(day.day)}` : `Add missed hours for ${dayName(day.day)}`}</b>
      <div className="tc-form-fields">
        {day.sheets.length > 1 && <label>Which entry<select value={sheet} onChange={e => pick(e.target.value)} style={field}>{day.sheets.map(x => <option key={x.id} value={x.id} style={{ color: 'var(--text-primary, #E8EDE7)', background: 'var(--team-field, #1A2620)' }}>{x.in} to {x.out}</option>)}</select></label>}
        <label>Start<input data-testid="correction-in" type="time" value={from} onChange={e => setFrom(e.target.value)} style={field} /></label>
        <label>Finish<input data-testid="correction-out" type="time" value={to} onChange={e => setTo(e.target.value)} style={field} /></label>
        <label>Break, minutes<input data-testid="correction-break" inputMode="numeric" value={brk} onChange={e => setBrk(e.target.value.replace(/\D/g, ''))} style={field} /></label>
        <label className="tc-form-why">Why (always kept)<input data-testid="correction-reason" value={why} onChange={e => setWhy(e.target.value)} placeholder="For example: stayed back to cover the close" style={field} /></label>
      </div>
      {refusedWords && <p data-testid="correction-refused" role="alert" style={{ margin: 0, fontSize: 14, color: C.amber }}>{refusedWords}</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" data-testid="correction-save" disabled={busy} style={btn(true)} onClick={() => void onSave({ timesheet_id: s?.id ?? null, in: from, out: to, break_minutes: Number(brk) || 0, reason: why })}>{busy ? 'Saving…' : 'Save correction'}</button>
        <button type="button" style={btn()} onClick={onCancel}>Cancel</button>
        <span style={{ fontSize: 14, color: C.muted }}>The closed times stay as they are. The difference goes into the next pay run.</span>
      </div>
    </div>
  )
}

/** A whole day of leave, added in place and approved by the person adding it. Part of a day is given on the Leave page. */
function LeaveForm({ day, busy, onCancel, onSave }: { day: string; busy: boolean; onCancel: () => void; onSave: (body: Record<string, unknown>) => Promise<boolean> }) {
  const [type, setType] = useState('annual'), [why, setWhy] = useState('')
  return (
    <div className="tc-form">
      <b style={{ fontSize: 14 }}>Add a day of leave on {dayName(day)}</b>
      <div className="tc-form-fields">
        <label>Kind of leave<select data-testid="timecard-leave-type" value={type} onChange={e => setType(e.target.value)} style={field}>{['annual', 'sick', 'compassionate', 'unpaid', 'other'].map(t => <option key={t} value={t} style={{ color: 'var(--text-primary, #E8EDE7)', background: 'var(--team-field, #1A2620)' }}>{LEAVE_WORDS[t]}</option>)}</select></label>
        <label className="tc-form-why">Why (kept with the leave)<input data-testid="timecard-leave-reason" value={why} onChange={e => setWhy(e.target.value)} placeholder="For example: called in sick at 7 am" style={field} /></label>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" data-testid="timecard-leave-save" disabled={!why.trim() || busy} style={btn(true)} onClick={() => void onSave({ leave_type: type, start_date: day, end_date: day, days_taken: 1, status: 'approved', notes: why.trim() })}>{busy ? 'Saving…' : 'Add leave'}</button>
        <button type="button" style={btn()} onClick={onCancel}>Cancel</button>
        <span style={{ fontSize: 14, color: C.muted }}>A whole day, approved now. For part of a day, use the Leave page.</span>
      </div>
    </div>
  )
}

/** Stacked days: on a phone, and beside the roster, where the card is a third of the screen. */
const NARROW = `  .tc-row{display:block;padding:10px 12px}
  .tc-row.tc-labels{display:none}
  .tc-row>span{display:block;margin:2px 0}
  .tc-lab{display:inline}
  .tc-stack{display:inline;margin-right:8px}
  .tc-quiet{position:static;width:auto;height:auto;clip:auto;white-space:normal;display:block}
  .tc-line{white-space:normal;display:block}
  .tc-acts{justify-content:flex-start;margin-top:6px}
  .tc-acts button,.tc-tools button,.tc-tools a{min-height:44px!important}
  .tc-under{grid-template-columns:minmax(0,1fr)}
  .tc-form-fields label,.tc-form-fields .tc-form-why{flex:1 1 100%}
  .tc-totals,.tc-history{max-height:none}
  .tc-tools{justify-content:flex-start}`
const CSS = `
.tc{font-size:14px;line-height:1.3}
.tc-head{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:6px}
.tc-beside{white-space:nowrap}@media (max-width:1099px){.tc-tools .tc-beside{display:none!important}}
.tc-tools{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.tc-grid{background:${C.card};border-radius:10px;overflow:hidden}
.tc-row{display:grid;grid-template-columns:104px 150px 58px 96px 64px 96px minmax(0,1fr) 132px;gap:8px;align-items:center;padding:3px 10px;min-height:42px;border-top:1px solid ${C.line}}
.tc-labels{min-height:24px;font-size:12px;color:${C.muted};text-transform:uppercase;letter-spacing:.04em;border-top:none;background:${C.raised}}
.tc-lab{display:none;color:${C.muted}}
.tc-stack{display:block}
.tc-none{color:${C.muted}}
.tc-lines{display:flex;flex-wrap:wrap;gap:2px 10px}
.tc-line{white-space:nowrap}
.tc-line-wide{display:block;white-space:normal;padding:3px 0;border-top:1px solid ${C.line}}
.tc-line-wide:first-child{border-top:none}
.tc-reason{color:${C.muted}}
.tc-quiet{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.tc-issue{color:${C.amber};white-space:normal;flex-basis:100%;font-size:13px}
.tc-acts{display:flex;gap:6px;justify-content:flex-end}
.tc-form{background:${C.raised};padding:10px 12px;display:grid;gap:8px;border-top:1px solid ${C.line}}
.tc-form-fields{display:flex;flex-wrap:wrap;gap:8px}
.tc-form-fields label{flex:0 0 130px}
.tc-form-fields .tc-form-why{flex:1 1 220px}
.tc-form-fields label{font-size:13px;color:${C.muted}}
.tc-under{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr) minmax(0,1.2fr);gap:10px;margin-top:8px}
.tc-box{background:${C.card};border-radius:10px;padding:8px 12px;min-width:0}
.tc-box h2{font-size:13px;font-weight:700;margin:0 0 4px;text-transform:uppercase;letter-spacing:.04em;color:${C.muted}}
.tc-totals,.tc-history{max-height:170px;overflow:auto}
@media (max-width:820px){
${NARROW}
}
.tc-side{container-type:inline-size}
@container (max-width:820px){
${NARROW}
}
@media print{
  @page{size:A4 landscape;margin:10mm}
  body *{visibility:hidden!important}
  .tc,.tc *{visibility:visible!important;color:#000!important;background:#fff!important;border-color:#bbb!important}
  .tc{position:absolute;left:0;top:0;width:100%;font-size:11px}
  .tc-noprint,.tc-form{display:none!important}
  .tc-row{min-height:0;padding:3px 6px;grid-template-columns:90px 130px 46px 60px 56px 80px minmax(0,1fr)}
  .tc-quiet{position:static;width:auto;height:auto;clip:auto;white-space:normal}
  .tc-line{white-space:normal;display:block}
  .tc-totals,.tc-history{max-height:none;overflow:visible}
  .tc-box,.tc-grid{border:1px solid #bbb;break-inside:avoid}
}
`
