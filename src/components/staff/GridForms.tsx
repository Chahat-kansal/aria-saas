'use client'
/**
 * TEAM-7 — the small forms the grid opens: leave for one person or many, one entry for many people, and moving, copying or taking off the shifts of
 * everyone ticked. Leave goes through the same route as the Leave page and the person's own sheet: one approved leave, its shifts made open.
 */
import { useState } from 'react'
import { addDays, at, dayName, dayShort, minuteOf, paidHours } from '@/lib/staff/dayline'
import type { LinePerson } from '@/lib/staff/dayline-load'
import type { ShiftEntry } from '@/lib/staff/roster'
import { copyShift } from '@/lib/staff/shift-edits'
import { alert14, full, openWords, type RosterTools } from './ShiftTools'
import { btn, field, lab, para, row, send } from './hr-ui'
import { L } from './dayline-bits'
import { OwnerSheet } from './NeedsYou'

export const LEAVE_KINDS: Array<[string, string]> = [['annual', 'Annual leave'], ['sick', 'Sick leave'], ['personal', 'Personal or carer’s leave'], ['compassionate', 'Compassionate leave'], ['parental', 'Parental leave'], ['long_service', 'Long service leave'], ['unpaid', 'Unpaid time off'], ['other', 'Other']]
const tick = { width: 22, height: 22, accentColor: '#2D5240' }, n_ = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`

export function LeaveForm({ people, day, hours, owner, tools, onClose }: { people: LinePerson[]; day: string; /** The shift it was opened from, for "only some hours". */ hours?: { from: string; to: string } | null; owner: boolean; tools: RosterTools; onClose: () => void }) {
  const [kind, setKind] = useState('annual'), [whole, setWhole] = useState(true), [w, setW] = useState(hours ?? { from: '09:00', to: '12:00' }), [days, setDays] = useState('1'), [first, setFirst] = useState(day), [note, setNote] = useState(''), [open, setOpen] = useState(owner), [busy, setBusy] = useState(false), [left, setLeft] = useState<string[]>([])
  const n = Math.round(Number(days)), bad = !(n >= 1 && n <= 366) || !first || (!whole && !(w.from < w.to)), who = people.length === 1 ? people[0].first : `${people.length} people`, last = bad ? first : addDays(first, n - 1)
  const go = async () => {
    setBusy(true); setLeft([])
    if (tools.dirty && !(await tools.save())) { setBusy(false); return }
    // Part of a day is one leave for each day, because a leave with hours covers one day.
    const jobs = people.flatMap(p => (whole ? [{ p, from: first, to: last }] : Array.from({ length: n }, (_, i) => ({ p, from: addDays(first, i), to: addDays(first, i) }))))
    let done = 0, gaps = 0, up = 0, unknown = false; const missed: string[] = []
    for (const j of jobs) {
      const r = await send('/api/staff/roster/time-off', 'POST', { staff_id: j.p.id, from: j.from, to: j.to, leave_type: kind, part: whole ? null : w, note: note.trim() || null, days: null, ...(open ? { open: true } : {}) }) as { days: number | null; empty: number; changed: number; missed: string[]; open: number } | null
      if (!r) { missed.push(`${j.p.first}, ${dayShort(j.from)}`); continue }
      done++; gaps += r.empty + r.changed; up += Math.max(0, r.open); if (r.days === null) unknown = true; missed.push(...r.missed)
    }
    setBusy(false)
    if (!done) { setLeft(missed); return }
    tools.reload(`Leave is on for ${who}${n > 1 ? `, ${n_(n, 'day')}` : ''}.${gaps ? ` ${n_(gaps, 'shift')} changed.` : ''}${openWords(up || undefined)}${unknown ? ' How much of a day it was is not known: set their usual day on their record.' : ''}${missed.length ? ` Not done: ${missed.join('; ')}.` : ''}`); onClose()
  }
  return <OwnerSheet title={`Leave for ${who}`} onClose={onClose}><div data-testid="roster-leave-form">
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
      <label style={{ ...lab, gridColumn: '1 / -1' }}>Kind<select data-testid="roster-leave-type" value={kind} onChange={e => setKind(e.target.value)} style={field}>{LEAVE_KINDS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
      <label style={lab}>First day<input type="date" value={first} onChange={e => setFirst(e.target.value)} style={field} /></label>
      <label style={lab}>For how many days<input data-testid="roster-leave-days" type="number" min={1} max={366} value={days} onChange={e => setDays(e.target.value)} style={field} /></label>
    </div>
    <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 15 }}><input data-testid="roster-leave-whole-day" type="checkbox" checked={whole} onChange={e => setWhole(e.target.checked)} style={tick} />The whole day</label>
    {!whole && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><label style={{ ...lab, marginTop: 0 }}>From<input data-testid="roster-leave-from" type="time" value={w.from} onChange={e => setW(v => ({ ...v, from: e.target.value }))} style={field} /></label><label style={{ ...lab, marginTop: 0 }}>Until<input data-testid="roster-leave-to" type="time" value={w.to} onChange={e => setW(v => ({ ...v, to: e.target.value }))} style={field} /></label></div>}
    <label style={lab}>Note (optional)<input value={note} onChange={e => setNote(e.target.value)} maxLength={300} style={field} /></label>
    {owner && <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 15 }}><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} style={tick} />Make their shifts open shifts, for whoever is free</label>}
    {left.length > 0 && <p role="alert" style={alert14}>Nothing was put on. {left.join('; ')}.</p>}
    <p style={para}>{!bad && n > 1 ? `${dayShort(first)} to ${dayShort(last)}. ` : ''}It is approved leave, the same as on the Leave page. Nobody is texted or emailed.</p>
    <button type="button" data-testid="roster-leave-save" disabled={bad || busy} style={{ ...full, opacity: bad || busy ? .5 : 1 }} onClick={() => void go()}>{busy ? 'Saving…' : tools.dirty ? 'Save my changes and give leave' : 'Give leave'}</button>
  </div></OwnerSheet>
}

const ENTRIES: Array<[string, string]> = [['meeting', 'Meeting'], ['training', 'Training'], ['public-holiday', 'Public holiday'], ['other', 'Other']]
type ManyDo = 'entry' | 'move' | 'copy' | 'take-off' | 'leave'
export function ManyBar({ people, days, today, shifts, site, owner, tools, onChange, onClear }: { people: LinePerson[]; days: string[]; today: string; shifts: ShiftEntry[]; site: string | null; owner: boolean; tools: RosterTools; onChange: (next: ShiftEntry[], said: string, added: ShiftEntry[]) => void; onClear: () => void }) {
  const [doing, setDoing] = useState<ManyDo | null>(null), [kind, setKind] = useState('meeting'), [words, setWords] = useState(''), [day, setDay] = useState(days.includes(today) ? today : days[0]), [to, setTo] = useState(days[1] ?? days[0]), [w, setW] = useState({ from: '14:00', to: '15:00' })
  const ids = new Set(people.map(p => p.id)), theirs = shifts.filter(s => ids.has(s.staff_member_id)), on = theirs.filter(s => day === 'week' || s.start_time.slice(0, 10) === day), free = on.filter(s => !s.locked && !s.absent), held = on.length - free.length, close = () => setDoing(null), what = kind === 'other' ? words.trim() : ENTRIES.find(e => e[0] === kind)![1]
  const start = (d: ManyDo) => { setDoing(d); if (day === 'week' && d !== 'take-off') setDay(days[0]) }
  const entry = () => {
    const a = minuteOf(day, `${day}T${w.from}`), z0 = minuteOf(day, `${day}T${w.to}`), z = z0 <= a ? z0 + 1440 : z0
    const made = people.map(p => { const s: ShiftEntry = { id: crypto.randomUUID(), staff_member_id: p.id, staff_name: p.name, staff_color: p.color || '#7FB897', outlet_id: site, area_id: null, area_name: null, role: what, start_time: at(day, a), end_time: at(day, z), break_minutes: 0, hours: 0, cost_cents: 0, notes: what, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' }; return { ...s, hours: paidHours(s) } })
    onChange([...shifts, ...made], `${what} is on for ${people.length} people, ${dayName(day)}.`, made); close(); onClear()
  }
  const shift = (copy: boolean) => { const made = free.map(s => (copy ? copyShift(s, to, null, crypto.randomUUID()) : { ...copyShift(s, to, null, s.id), pattern: s.pattern ?? null })), gone = new Set(free.map(s => s.id)); onChange([...(copy ? shifts : shifts.filter(s => !gone.has(s.id))), ...made], `${n_(made.length, 'shift')} ${copy ? 'copied' : 'moved'} to ${dayName(to)}.`, made); close(); onClear() }
  const off = () => { const gone = new Set(free.map(s => s.id)); onChange(shifts.filter(s => !gone.has(s.id)), `${n_(gone.size, 'shift')} taken off.`, []); close(); onClear() }
  const act = (id: ManyDo, t: string) => <button key={id} type="button" data-testid="roster-many-action" data-action={id} className="m-tap-ok" onClick={() => start(id)} style={{ ...btn(), minHeight: 32, height: 32, padding: '0 11px', fontSize: 13.5, borderColor: 'var(--team-line, rgba(232,237,231,.35))', color: 'var(--text-primary, #E8EDE7)' }}>{t}</button>
  const dayPick = (v: string, set: (d: string) => void, label: string, week = false) => <label style={lab}>{label}<select value={v} onChange={e => set(e.target.value)} style={field}>{week && <option value="week">The whole week</option>}{days.map(d => <option key={d} value={d}>{dayShort(d)}</option>)}</select></label>
  return <>
    <div role="region" aria-label="Several people picked" data-testid="roster-many-bar" data-count={people.length} style={{ position: 'absolute', left: '50%', bottom: 42, transform: 'translateX(-50%)', zIndex: 28, display: 'flex', alignItems: 'center', gap: 6, padding: '7px 8px 7px 14px', borderRadius: 12, background: 'var(--team-card, #16211b)', color: 'var(--text-primary, #E8EDE7)', border: '1px solid var(--team-accent, #7FB897)', boxShadow: '0 12px 34px var(--team-shade, rgba(0,0,0,.4))', fontSize: 14, whiteSpace: 'nowrap' }}>
      <b>{people.length} picked</b>{act('entry', 'One entry')}{act('move', 'Move')}{act('copy', 'Copy')}{act('leave', 'Leave')}{act('take-off', 'Take off')}<button type="button" className="m-tap-ok" aria-label="Pick nobody" onClick={onClear} style={{ ...btn(), minHeight: 32, height: 32, width: 32, padding: 0, border: 'none', color: 'var(--text-primary, #E8EDE7)' }}>✕</button>
    </div>
    {doing === 'leave' && <LeaveForm people={people} day={day === 'week' ? days[0] : day} owner={owner} tools={tools} onClose={() => { close(); onClear() }} />}
    {doing === 'entry' && <OwnerSheet title={`One entry for ${people.length} people`} onClose={close}><div data-testid="roster-many-form">
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <label style={lab}>What it is<select data-testid="roster-many-kind" value={kind} onChange={e => setKind(e.target.value)} style={field}>{ENTRIES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label style={lab}>Day<input data-testid="roster-many-day" type="date" min={days[0]} max={days[days.length - 1]} value={day} onChange={e => setDay(e.target.value)} style={field} /></label>
        {kind === 'other' && <label style={{ ...lab, gridColumn: '1 / -1' }}>In your words<input value={words} maxLength={40} onChange={e => setWords(e.target.value)} placeholder="Stocktake briefing" style={field} /></label>}
        <label style={lab}>From<input data-testid="roster-many-start" type="time" value={w.from} onChange={e => setW(v => ({ ...v, from: e.target.value }))} style={field} /></label>
        <label style={lab}>Until<input data-testid="roster-many-end" type="time" value={w.to} onChange={e => setW(v => ({ ...v, to: e.target.value }))} style={field} /></label>
      </div>
      <p style={para}>Each person gets it on their own row, as a shift with that name, on your draft.{kind === 'public-holiday' ? ' It counts as rostered hours. To give the day off instead, use Leave.' : ''}</p>
      <button type="button" data-testid="roster-many-save" disabled={!what || !days.includes(day) || !w.from || !w.to} style={{ ...full, opacity: !what || !days.includes(day) ? .5 : 1 }} onClick={entry}>Put it on for {people.length} people</button>
    </div></OwnerSheet>}
    {(doing === 'move' || doing === 'copy' || doing === 'take-off') && <OwnerSheet title={doing === 'move' ? 'Move their shifts' : doing === 'copy' ? 'Copy their shifts' : 'Take their shifts off'} onClose={close}>
      <div style={{ display: 'grid', gridTemplateColumns: doing === 'take-off' ? '1fr' : '1fr 1fr', gap: 10 }}>{dayPick(day, setDay, doing === 'take-off' ? 'From' : 'Shifts on', doing === 'take-off')}{doing !== 'take-off' && dayPick(to, setTo, 'To')}</div>
      <p style={{ ...para, color: L.text }}>{n_(free.length, 'shift')}{held ? `. ${held} locked or absent ${held === 1 ? 'stays where it is' : 'stay where they are'}` : ''}.</p>
      <div style={row}><button type="button" disabled={!free.length || (doing !== 'take-off' && to === day)} style={{ ...btn(true), flex: 1, minHeight: 48, opacity: !free.length || (doing !== 'take-off' && to === day) ? .5 : 1 }} onClick={() => (doing === 'take-off' ? off() : shift(doing === 'copy'))}>{doing === 'move' ? 'Move them' : doing === 'copy' ? 'Copy them' : 'Take them off'}</button></div>
    </OwnerSheet>}
  </>
}
