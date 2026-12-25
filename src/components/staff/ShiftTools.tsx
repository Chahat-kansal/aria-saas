'use client'
/**
 * TEAM-5 — what can be done to one shift, a pane each: copies, a swap, absent. Its times, parts and comment are on the panel itself (ShiftPanel). Copies this week and swaps
 * are edits to the draft on screen. Absent, and copies onto later weeks, land on the saved roster, so each says so before the tap.
 */
import { useState } from 'react'
import { addDays, dayName, dayShort, freeCheck, timesOf } from '@/lib/staff/dayline'
import type { DayLineData, LinePerson } from '@/lib/staff/dayline-load'
import type { ShiftEntry } from '@/lib/staff/roster'
import { copyShift, exchange, exchangeProblems, repeatPlan } from '@/lib/staff/shift-edits'
import { whyNotFree } from '@/lib/staff/who-is-free'
import { btn, field, lab, para, row, send, Switch } from './hr-ui'
import { L } from './dayline-bits'

/** What the page lends the sheets: saving first, and reading the week again after a tap that changed the saved one. */
export interface RosterTools { dirty: boolean; published: boolean; /** Saves the draft. false = it did not save. */ save: () => Promise<boolean>; reload: (said: string) => void }
export const full = { ...btn(true), width: '100%', minHeight: 48, marginTop: 12 } as const
export const alert14 = { ...para, color: L.text, paddingLeft: 10, borderLeft: '3px solid ' + L.amber } as const
const Back = ({ go }: { go: () => void }) => <button type="button" style={{ ...btn(), width: '100%', marginTop: 8 }} onClick={go}>Back</button>
const cap = (t: string) => t[0].toUpperCase() + t.slice(1)
const n = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`

/** Copies: any day of the next four weeks, for the same person or someone else. */
export function CopyPane({ s, data, shifts, week, site, tools, onDraft, onBack, onDone }: { s: ShiftEntry; data: DayLineData; shifts: ShiftEntry[]; week: string[]; site: string | null; tools: RosterTools; onDraft: (added: ShiftEntry[]) => void; onBack: () => void; onDone: () => void }) {
  const [who, setWho] = useState(s.staff_member_id), [days, setDays] = useState<string[]>([]), [busy, setBusy] = useState(false), [skipped, setSkipped] = useState<Array<{ day: string; why: string }> | null>(null)
  const to = data.people.find(p => p.id === who) ?? null, own = s.start_time.slice(0, 10), check = freeCheck(shifts, data.check), last = week[6]
  const cells = Array.from({ length: 28 }, (_, i) => addDays(week[0], i)), copy = (d: string) => copyShift(s, d, to, crypto.randomUUID())
  // This week is checked here; a later one is checked against its own shifts when it is saved.
  const why = (d: string): string | null => { if (d < data.today) return 'over'; if (d === own && who === s.staff_member_id) return 'this shift'; if (d > last) return null; const x = copy(d); return whyNotFree(who, x.start_time, x.end_time, check, [], x.break_minutes) }
  const daily = who === s.staff_member_id ? repeatPlan(s, week.filter(d => d > own).length, shifts, data.check).filter(x => !x.why && x.day >= data.today).map(x => x.day) : cells.filter(d => d <= last && !why(d)), weekly = [1, 2, 3].map(k => addDays(own, k * 7)).filter(d => cells.includes(d) && !why(d)), later = days.filter(d => d > last), here = days.filter(d => d <= last)
  const go = async () => {
    setBusy(true)
    if (later.length) {
      const r = await send('/api/staff/roster/shift', 'POST', { action: 'later', outlet_id: site, shifts: later.map(copy) }) as { added?: unknown[]; skipped?: Array<{ day: string; why: string }> } | null
      if (!r) { setBusy(false); return }
      if (here.length) onDraft(here.map(copy))
      setBusy(false)
      if (r.skipped?.length) { setSkipped(r.skipped); setDays([]); return }
      if (!here.length) tools.reload(`${n(later.length, 'copy').replace('copys', 'copies')} on later drafts. Staff see them when you publish those weeks.`)
      onDone(); return
    }
    onDraft(here.map(copy)); setBusy(false); onDone()
  }
  return <>
    <p style={para}>{timesOf(s)}{s.role ? `, ${s.role}` : ''}. Pick the days to copy it to.</p>
    <label style={lab}>For<select value={who} onChange={e => { setWho(e.target.value); setDays([]) }} style={field}>{data.people.filter(p => !p.gone).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <div style={row}>
      {daily.length > 0 && <button type="button" style={btn()} onClick={() => setDays(v => [...new Set([...v, ...daily])])}>Rest of this week</button>}
      {weekly.length > 0 && <button type="button" style={btn()} onClick={() => setDays(v => [...new Set([...v, ...weekly])])}>Every {dayName(own)} for 3 weeks</button>}
      {days.length > 0 && <button type="button" style={btn()} onClick={() => setDays([])}>Clear</button>}
    </div>
    <div role="group" aria-label="Days to copy to" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4, marginTop: 10 }}>{cells.map(d => { const no = why(d), on = days.includes(d); return <button key={d} type="button" aria-pressed={on} disabled={!!no} aria-label={dayShort(d) + (no ? `, ${no}` : '')} title={no ?? undefined} onClick={() => setDays(v => (on ? v.filter(x => x !== d) : [...v, d]))} style={{ ...btn(on), padding: 0, minHeight: 52, fontSize: 14, lineHeight: 1.25, flexDirection: 'column', opacity: no ? .4 : 1 }}><span style={{ fontWeight: 500 }}>{dayName(d).slice(0, 3)}</span>{Number(d.slice(8, 10))}</button> })}</div>
    {cells.filter(d => d <= last && d >= data.today && d !== own).map(d => ({ d, w: why(d) })).filter(x => x.w).map(x => <p key={x.d} style={{ ...para, margin: '4px 0 0' }}>{dayName(x.d)}: {x.w}.</p>)}
    {skipped && <div role="status">{skipped.map((x, i) => <p key={i} style={alert14}>{dayShort(x.day)} was not copied: {x.why}.</p>)}<button type="button" style={full} onClick={() => { tools.reload('The other copies are on their drafts.'); onDone() }}>Done</button></div>}
    {!skipped && <><p style={para}>{later.length ? 'Copies on later weeks go straight onto those drafts. A week staff can already see is left alone, and you are told.' : 'Copies this week go on your draft.'}</p>
      <button type="button" disabled={!days.length || busy} style={{ ...full, opacity: !days.length || busy ? .5 : 1 }} onClick={() => void go()}>{busy ? 'Copying…' : days.length ? `Copy to ${n(days.length, 'day')}` : 'Pick a day'}</button></>}
    <Back go={onBack} />
  </>
}

export function SwapPane({ s, data, shifts, onSwap, onBack }: { s: ShiftEntry; data: DayLineData; shifts: ShiftEntry[]; onSwap: (next: ShiftEntry[], ids: string[]) => void; onBack: () => void }) {
  const [pick, setPick] = useState<string | null>(null), other = shifts.find(x => x.id === pick), name = (id: string) => data.people.find(p => p.id === id)?.first ?? shifts.find(x => x.staff_member_id === id)?.staff_name ?? 'They'
  const all = shifts.filter(x => x.staff_member_id !== s.staff_member_id && !x.locked && !x.absent && x.start_time.slice(0, 10) >= data.today).sort((a, b) => a.start_time.localeCompare(b.start_time)), wrong = other ? exchangeProblems(shifts, s.id, other.id, data.check, name) : []
  if (other) return <>
    <p style={{ fontSize: 15.5, lineHeight: 1.55, margin: '8px 0' }}>{name(other.staff_member_id)} takes {dayShort(s.start_time.slice(0, 10))}, {timesOf(s)}.<br />{name(s.staff_member_id)} takes {dayShort(other.start_time.slice(0, 10))}, {timesOf(other)}.</p>
    {wrong.map(w => <p key={w} style={alert14}>{w}</p>)}
    <button type="button" style={full} onClick={() => onSwap(exchange(shifts, s.id, other.id), [s.id, other.id])}>{wrong.length ? 'Swap them anyway' : 'Swap them'}</button><Back go={() => setPick(null)} />
  </>
  return <>
    <p style={para}>Which shift should {name(s.staff_member_id)} have instead?</p>
    {all.map(x => <button key={x.id} type="button" style={{ ...btn(), width: '100%', justifyContent: 'flex-start', textAlign: 'left', marginBottom: 6 }} onClick={() => setPick(x.id)}>{x.staff_name}, {dayName(x.start_time.slice(0, 10)).slice(0, 3)}, {timesOf(x)}</button>)}
    {!all.length && <p style={{ ...para, color: L.text }}>Nobody else has a shift still to come this week.</p>}
    <Back go={onBack} />
  </>
}

const WHYS: Array<{ t: string; leave: string }> = [{ t: 'Sick', leave: 'sick' }, { t: 'Looking after family', leave: 'personal' }, { t: 'Did not come in', leave: 'unpaid' }, { t: 'Something else', leave: 'other' }]
export const openWords = (made: number | undefined) => (made === undefined || made === 0 ? '' : made < 0 ? ' The open shift could not be made. Add it with “+ Open shift”.' : made === 1 ? ' An open shift is up for the gap.' : ` ${made} open shifts are up for the gaps.`)
/** Whole shift: the shift stays, marked absent. Part of it: it is cut back to the hours worked, and the rest is recorded as time off. */
export function AbsentPane({ s, p, owner, tools, onBack, onDone, onOpen }: { s: Pick<ShiftEntry, 'id' | 'staff_member_id' | 'staff_name' | 'start_time' | 'end_time'>; p: Pick<LinePerson, 'first'> | undefined; owner: boolean; tools: RosterTools; onBack: () => void; onDone: () => void; /** TEAM-7 — go straight on to filling the gap: the open shift is made unless it is switched off, and handed over. */ onOpen?: (openId: string) => void }) {
  const day = s.start_time.slice(0, 10), over = s.end_time.slice(0, 10) !== day, first = p?.first ?? s.staff_name
  const [why, setWhy] = useState(0), [words, setWords] = useState(''), [part, setPart] = useState(false), [from, setFrom] = useState(s.start_time.slice(11, 16)), [to, setTo] = useState(over ? '23:59' : s.end_time.slice(11, 16)), [record, setRecord] = useState(false), [open, setOpen] = useState(!!onOpen && owner), [busy, setBusy] = useState(false)
  const reason = why === 3 && words.trim() ? words.trim() : WHYS[why].t, leave = part || record
  const go = async () => {
    setBusy(true)
    if (tools.dirty && !(await tools.save())) { setBusy(false); return }
    const r = leave ? await send('/api/staff/roster/time-off', 'POST', { staff_id: s.staff_member_id, from: day, to: day, leave_type: WHYS[why].leave, part: part ? { from, to } : null, note: words.trim() || (why === 2 ? 'Did not come in' : null), days: null, ...(open ? { open } : {}) })
      : await send('/api/staff/roster/shift', 'POST', { action: 'absent', week_start: day, shift_id: s.id, staff_id: s.staff_member_id, reason, ...(open ? { open } : {}) })
    setBusy(false)
    if (!r) return
    tools.reload((part ? `${first}’s shift is cut back to the hours they work.` : `${first} is marked absent.`) + (leave ? r.days === null ? ' The time off is recorded, but how much of a day it was is not known: set their usual day on their record.' : ' The time off is recorded.' : '') + openWords(r.open as number | undefined))
    const made = (r.open_ids as string[] | undefined)?.[0]
    if (onOpen && made) onOpen(made); else onDone()
  }
  return <>
    <fieldset style={{ border: 'none', padding: 0, margin: '10px 0 0' }}><legend style={{ ...lab, margin: 0 }}>Why</legend><div style={{ ...row, marginTop: 6 }}>{WHYS.map((w, i) => <button key={w.t} type="button" aria-pressed={why === i} style={btn(why === i)} onClick={() => setWhy(i)}>{w.t}</button>)}</div></fieldset>
    {why === 3 && <label style={lab}>In a few words<input value={words} onChange={e => setWords(e.target.value)} maxLength={120} style={field} /></label>}
    <div role="group" aria-label="How much of the shift" style={row}><button type="button" aria-pressed={!part} style={{ ...btn(!part), flex: 1 }} onClick={() => setPart(false)}>Whole shift</button><button type="button" aria-pressed={part} style={{ ...btn(part), flex: 1 }} onClick={() => setPart(true)}>Part of it</button></div>
    {part ? <><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><label style={lab}>Away from<input type="time" value={from} onChange={e => setFrom(e.target.value)} style={field} /></label><label style={lab}>Until<input type="time" value={to} onChange={e => setTo(e.target.value)} style={field} /></label></div>
      <p style={para}>The shift is cut back to the hours {first} works. The rest goes on their leave record as {WHYS[why].leave === 'sick' ? 'sick leave' : WHYS[why].leave === 'personal' ? 'personal leave' : WHYS[why].leave === 'unpaid' ? 'unpaid time off' : 'other time off'}.{over ? ' For a shift past midnight, only the hours before midnight can be cut here.' : ''}</p></>
      : <div style={{ marginTop: 12 }}><Switch on={record} label="Also put it on their leave record" help={why === 0 ? 'As sick leave, so it comes off their balance.' : why === 1 ? 'As personal leave, so it comes off their balance.' : why === 2 ? 'As unpaid time off.' : 'As other time off.'} flip={setRecord} /></div>}
    {owner && <div style={{ marginTop: 10 }}><Switch on={open} label="Make an open shift for the gap" help="Staff who are free can ask for it in their app." flip={setOpen} /></div>}
    <p style={para}>{tools.published ? 'This goes straight onto the week your staff can see. Nobody is texted or emailed.' : 'This goes straight onto the saved draft.'}</p>
    <button type="button" disabled={busy || (part && !(from < to))} style={{ ...full, opacity: busy || (part && !(from < to)) ? .5 : 1 }} onClick={() => void go()}>{busy ? 'Saving…' : `${tools.dirty ? 'Save my changes and ' : ''}${part ? 'cut the shift back' : 'mark absent'}`.replace(/^./, c => cap(c))}</button>
    <Back go={onBack} />
  </>
}
