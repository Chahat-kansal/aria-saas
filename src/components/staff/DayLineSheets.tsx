'use client'
import { useReader } from '@/lib/query/use-read'
import { runRead } from '@/lib/query/client'
/**
 * TEAM-2 — the sheets behind Day line: one shift (earlier, later, longer, shorter, give to), one person (what to fix, hours they want, call), and
 * one short stretch (who is free, what they cost). Every change here is an edit to the draft on screen; nothing is saved or sent from a sheet
 * except the hours an owner says someone wants.
 */
import { useEffect, useState } from 'react'
import { dayName, dayShort, fixesFor, paidHours, retime, timesOf, type Fix, type Stretch } from '@/lib/staff/dayline'
import type { DayLineData, LineCandidate, LinePerson } from '@/lib/staff/dayline-load'
import { hoursAgainst, isUnder, wantsWords } from '@/lib/staff/hours-wanted'
import type { ShiftEntry } from '@/lib/staff/roster'
import { btn, field, lab, para, row, send } from './hr-ui'
import { OwnerSheet } from './NeedsYou'
import type { RuleBreach } from './RosterRuleCheck'
import { L, usd } from './dayline-bits'

const URL = '/api/staff/roster/dayline', small: React.CSSProperties = { display: 'block', fontSize: 14, color: L.muted, lineHeight: 1.45 }
const cap = (t: string | null) => (t ? t[0].toUpperCase() + t.slice(1) : '')
const post = async <T,>(body: unknown): Promise<T | null> => { try { return await runRead<T>(URL, { body }) } catch { return null } }
export const priceOf = (was: ShiftEntry, now: ShiftEntry) => post<{ was: number | null; now: number | null; hidden?: boolean }>({ action: 'cost', was, now })

type Who = { start: string; end: string; break_minutes: number; lengthened: boolean; people: LineCandidate[] }
/** Everyone, free first, with what they cost and where it puts their week. */
export function People({ q, pay, verb, not, find, onPick }: { /** Only names with this in them. */ find?: string; q: { date: string; from: number; to: number; role: string | null; outlet_id: string | null; shifts: unknown[]; exact: boolean }; pay: boolean; verb: string; not?: string; onPick: (p: LineCandidate, w: Who) => void }) {
  const [w, setW] = useState<Who | null | 'failed'>(null), key = JSON.stringify([q.date, q.from, q.to, q.role])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- asked again when the time changes, not on every redraw of the roster
  useEffect(() => { let on = true; setW(null); void post<Who>({ action: 'who', ...q }).then(r => { if (on) setW(r ?? 'failed') }); return () => { on = false } }, [key])
  if (w === null) return <p style={para} role="status">Checking who is free…</p>
  if (w === 'failed') return <p style={para} role="alert">Who is free could not be checked. Close this and try again.</p>
  const all = w.people.filter(p => p.id !== not && (!find?.trim() || p.name.toLowerCase().includes(find.trim().toLowerCase()))), free = all.filter(p => !p.busy), busy = all.filter(p => p.busy), long = paidHours({ start_time: w.start, end_time: w.end, break_minutes: w.break_minutes })
  return <>
    {w.lengthened && <p style={para}>The shortest shift your award pays for is longer than that, so this is {timesOf({ start_time: w.start, end_time: w.end })}.</p>}
    <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>{free.map(p => {
      const after = +(p.hours_week + long).toFixed(1), under = isUnder(p.hours_week, p.wants ?? null)
      return <li key={p.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 0', borderTop: '1px solid ' + L.line }}>
        <span style={{ fontSize: 15.5, minWidth: 0 }}><b>{p.name}</b>{pay && <> {p.cost_cents !== null ? usd(p.cost_cents) : 'cost unknown'}</>}
          <span style={small}>{[`Would be on ${hoursAgainst(after, p.wants ?? null)}`, p.over_38 ? 'over 38, so overtime' : p.past_wants ? 'more than they want' : under ? 'wants more hours' : '', p.has_skill === false && q.role ? `no ${q.role} skill recorded` : '', p.on_call ? 'happy to be asked late' : ''].filter(Boolean).map(cap).join('. ')}.</span></span>
        <button type="button" style={{ ...btn(true), flexShrink: 0 }} aria-label={`${verb} ${p.name}`} onClick={() => onPick(p, w)}>{verb}</button>
      </li>
    })}</ul>
    {!free.length && <p style={{ ...para, color: L.text }}>Nobody else is free then.</p>}
    {busy.length > 0 && <p style={para}>Not free: {busy.map(p => `${p.name} (${p.busy})`).join(', ')}.</p>}
  </>
}

export function ShortSheet({ date, s, role, data, shifts, site, onClose, onAdd }: { date: string; s: Stretch; role: string | null; data: DayLineData; shifts: ShiftEntry[]; site: string | null; onClose: () => void; onAdd: (staffId: string, start: string, end: string, brk: number, role: string | null, cost: number | null) => void }) {
  return <OwnerSheet title={`${dayShort(date)}: ${s.words}`} onClose={onClose}>
    <p style={para}>{role ? `The rule asks for a ${role}. ` : ''}Tap a name and the shift goes on your draft. They see it when you publish.</p>
    <People q={{ date, from: s.from, to: s.to, role, outlet_id: site, shifts, exact: false }} pay={data.pay} verb="Put on" onPick={(p, w) => onAdd(p.id, w.start, w.end, w.break_minutes, role, p.cost_cents)} />
  </OwnerSheet>
}


export function PersonSheet({ p, hours, count, data, shifts, breaches, onClose, onShift, onAdd, onFix, onWants, onOff, onPattern }: { p: LinePerson; /** Put time off on. */ onOff: (() => void) | null; /** Their repeating weeks. */ onPattern: (() => void) | null; hours: number; count: number; data: DayLineData; shifts: ShiftEntry[]; breaches: RuleBreach[]; onClose: () => void; onShift: (s: ShiftEntry, give?: boolean) => void; onAdd: () => void; onFix: (s: ShiftEntry, said: string) => void; onWants: () => void }) {
  const read = useReader()
  const [phone, setPhone] = useState<string | null | undefined>(undefined), [edit, setEdit] = useState(false), [f, setF] = useState({ min: String(p.wants?.min ?? ''), max: String(p.wants?.max ?? ''), shifts: String(p.wants?.shifts ?? '') }), [busy, setBusy] = useState(false)
  useEffect(() => { if (!data.owner) return; let on = true; read<{ phone: string | null }>(`${URL}?call=${encodeURIComponent(p.id)}`, { quiet: true }).then(j => { if (on) setPhone(j?.phone ?? null) }).catch(() => { if (on) setPhone(null) }); return () => { on = false } }, [p.id, data.owner, read])
  const mine = shifts.filter(s => s.staff_member_id === p.id).sort((a, b) => a.start_time.localeCompare(b.start_time)), wrong = breaches.filter(b => b.staff_member_id === p.id)
  const save = async () => { setBusy(true); const r = await send(URL, 'POST', { action: 'wants', staff_id: p.id, ...f }); setBusy(false); if (r) { setEdit(false); onWants() } }
  const fix = (s: ShiftEntry, x: Fix) => (x.to === 'give' ? onShift(s, true) : onFix(x.to === 'break' ? { ...s, break_minutes: x.minutes, hours: paidHours({ ...s, break_minutes: x.minutes }) } : retime(s, x.start, x.end), `Done: ${x.label.toLowerCase()}.`))
  return <OwnerSheet title={p.name} onClose={onClose}>
    <p style={para}>{p.job}. {count} {count === 1 ? 'shift' : 'shifts'} this week, {hoursAgainst(hours, p.wants)}.{p.wants?.shifts ? ` Would like about ${p.wants.shifts} ${p.wants.shifts === 1 ? 'shift' : 'shifts'} a week.` : ''}{p.elsewhere_hours ? ` ${p.elsewhere_hours} of those hours are outside this roster.` : ''}</p>
    {wrong.map((b, i) => { const s = mine.find(x => x.id === b.shift_id); return <div key={i}><p style={{ ...para, color: L.text, paddingLeft: 10, borderLeft: '3px solid ' + L.amber }}>{b.text}</p>
      {s && <div style={row}>{fixesFor(b.kind, s, shifts, data.check, data.check.near).map(x => <button key={x.label} type="button" style={btn()} onClick={() => fix(s, x)}>{x.label}</button>)}<button type="button" style={btn()} onClick={() => onShift(s)}>Open the shift</button></div>}</div> })}
    <h3 style={{ fontSize: 15.5, margin: '16px 0 4px' }}>Hours wanted: {wantsWords(p.wants)}</h3>
    {p.they_said && <p style={para}>{p.first} asked for {wantsWords(p.they_said)}.</p>}
    {!data.owner ? null : !edit ? <button type="button" style={btn()} onClick={() => setEdit(true)}>{p.wants ? 'Change' : 'Set hours wanted'}</button> : <div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>{([['min', 'At least, h'], ['max', 'At most, h'], ['shifts', 'Shifts']] as const).map(([k, t]) => <label key={k} style={lab}>{t}<input inputMode="decimal" value={f[k]} onChange={e => setF(v => ({ ...v, [k]: e.target.value }))} style={field} /></label>)}</div>
      <p style={para}>A week. Leave all three empty to go back to what {p.first} says. The drafted week tries for this; it is not a promise.</p>
      <div style={row}><button type="button" disabled={busy} style={btn(true)} onClick={() => void save()}>{busy ? 'Saving…' : 'Save hours wanted'}</button><button type="button" style={btn()} onClick={() => setEdit(false)}>Cancel</button></div>
    </div>}
    <h3 style={{ fontSize: 15.5, margin: '16px 0 4px' }}>This week</h3>
    {mine.map(s => <button key={s.id} type="button" style={{ ...btn(), width: '100%', textAlign: 'left', marginBottom: 6 }} onClick={() => onShift(s)}>{dayName(s.start_time.slice(0, 10))}, {timesOf(s)}{s.absent ? ', absent' : s.locked ? ', locked' : ''}</button>)}
    {!mine.length && <p style={para}>No shifts here this week.</p>}
    <div style={row}><button type="button" style={{ ...btn(), flex: 1 }} onClick={onAdd}>Add a shift</button>
      {onOff && <button type="button" style={{ ...btn(), flex: 1 }} onClick={onOff}>Time off</button>}{onPattern && <button type="button" style={{ ...btn(), flex: 1 }} onClick={onPattern}>{p.repeats ? 'Repeating weeks' : 'Repeat their weeks'}</button>}
      {data.owner && phone && <a href={`tel:${phone}`} style={{ ...btn(true), flex: 1 }}>Call {p.first}</a>}</div>
    {data.owner && phone === null && <p style={para}>No phone number on file.</p>}
  </OwnerSheet>
}
