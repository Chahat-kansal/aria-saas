'use client'
import { useReader } from '@/lib/query/use-read'
import { runRead } from '@/lib/query/client'
/**
 * TEAM-2 — the sheets behind Day line: one shift (earlier, later, longer, shorter, give to), one person (what to fix, hours they want, call), and
 * one short stretch (who is free, what they cost). Every change here is an edit to the draft on screen; nothing is saved or sent from a sheet
 * except the hours an owner says someone wants.
 */
import { useEffect, useState } from 'react'
import { clock, dayName, dayShort, fixesFor, landing, move, paidHours, retime, timesOf, weekHours, type Fix, type Move, type Stretch } from '@/lib/staff/dayline'
import type { DayLineData, LineCandidate, LinePerson } from '@/lib/staff/dayline-load'
import { hoursAgainst, isUnder, wantsWords } from '@/lib/staff/hours-wanted'
import type { ShiftEntry } from '@/lib/staff/roster'
import { whyOf } from '@/lib/staff/auto-roster'
import { btn, field, lab, para, row, send } from './hr-ui'
import { giveTo, heldFast } from '@/lib/staff/shift-edits'
import { partTimes } from '@/lib/staff/shift-parts'
import { untouched } from '@/lib/staff/roster-pattern'
import { CoverSheet, OwnerSheet } from './NeedsYou'
import { AbsentPane, CommentPane, CopyPane, PartsPane, SwapPane, type RosterTools } from './ShiftTools'
import type { RuleBreach } from './RosterRuleCheck'
import { costWords, L, usd } from './dayline-bits'

const URL = '/api/staff/roster/dayline', small: React.CSSProperties = { display: 'block', fontSize: 14, color: L.muted, lineHeight: 1.45 }
const cap = (t: string | null) => (t ? t[0].toUpperCase() + t.slice(1) : '')
const post = async <T,>(body: unknown): Promise<T | null> => { try { return await runRead<T>(URL, { body }) } catch { return null } }
export const priceOf = (was: ShiftEntry, now: ShiftEntry) => post<{ was: number | null; now: number | null; hidden?: boolean }>({ action: 'cost', was, now })

type Who = { start: string; end: string; break_minutes: number; lengthened: boolean; people: LineCandidate[] }
/** Everyone, free first, with what they cost and where it puts their week. */
function People({ q, pay, verb, not, onPick }: { q: { date: string; from: number; to: number; role: string | null; outlet_id: string | null; shifts: unknown[]; exact: boolean }; pay: boolean; verb: string; not?: string; onPick: (p: LineCandidate, w: Who) => void }) {
  const [w, setW] = useState<Who | null | 'failed'>(null), key = JSON.stringify([q.date, q.from, q.to, q.role])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- asked again when the time changes, not on every redraw of the roster
  useEffect(() => { let on = true; setW(null); void post<Who>({ action: 'who', ...q }).then(r => { if (on) setW(r ?? 'failed') }); return () => { on = false } }, [key])
  if (w === null) return <p style={para} role="status">Checking who is free…</p>
  if (w === 'failed') return <p style={para} role="alert">Who is free could not be checked. Close this and try again.</p>
  const all = w.people.filter(p => p.id !== not), free = all.filter(p => !p.busy), busy = all.filter(p => p.busy), long = paidHours({ start_time: w.start, end_time: w.end, break_minutes: w.break_minutes })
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

const STEPS: Array<[Move, string]> = [['earlier', '15 min earlier'], ['later', '15 min later'], ['shorter', '15 min shorter'], ['longer', '15 min longer'], ['day_before', 'Day before'], ['day_after', 'Day after']]
type Pane = 'main' | 'give' | 'parts' | 'copy' | 'swap' | 'absent' | 'comment'
const PANES: Record<Exclude<Pane, 'main' | 'give'>, string> = { parts: 'Parts of the shift', copy: 'Copy or repeat', swap: 'Swap', absent: 'Mark absent', comment: 'Comment' }
/** One shift and everything that can be done to it. Every view of the schedule opens this one, so a locked shift is locked in all of them. */
export function ShiftSheet({ shift, data, shifts, breaches, week, site, start, areas, tools, onClose, onChange, onMore }: { shift: ShiftEntry; data: DayLineData; shifts: ShiftEntry[]; breaches: RuleBreach[]; week: string[]; site: string | null; start?: 'give'; areas: Array<{ id: string; name: string }>; tools: RosterTools; onClose: () => void; /** The week with this in it. Closes the sheet. */ onChange: (next: ShiftEntry[], said: string) => void; onMore: () => void }) {
  const fast = heldFast(shift), [s, setS] = useState(shift), [pane, setPane] = useState<Pane>(start === 'give' && !fast ? 'give' : 'main'), [busy, setBusy] = useState(false), [cover, setCover] = useState(false), [cost, setCost] = useState<{ was: number | null; now: number | null } | null>(null)
  const changed = s.start_time !== shift.start_time || s.end_time !== shift.end_time || s.break_minutes !== shift.break_minutes || s.staff_member_id !== shift.staff_member_id, key = JSON.stringify([s.start_time, s.end_time, s.break_minutes, s.staff_member_id])
  const who = data.people.find(p => p.id === s.staff_member_id), first = who?.first ?? s.staff_name, day = s.start_time.slice(0, 10), over = day < data.today
  useEffect(() => {
    if (!data.pay) return
    let on = true; const t = setTimeout(() => void priceOf(shift, s).then(r => { if (on && r) setCost(r) }), 350)
    return () => { on = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- priced when the times or the person change
  }, [key])
  const problems = who && !shift.absent ? landing(s, shifts, data.check, who) : [], mine = changed ? [] : breaches.filter(b => b.shift_id === s.id)
  const apply = (f: Fix) => (f.to === 'give' ? setPane('give') : setS(f.to === 'break' ? { ...s, break_minutes: f.minutes, hours: paidHours({ ...s, break_minutes: f.minutes }) } : retime(s, f.start, f.end)))
  const put = (x: ShiftEntry, said: string) => onChange(shifts.map(o => (o.id === x.id ? x : o)), said + ' Not saved yet.')
  /** A new person or a new day costs something else; one with no rate on file stays unknown. */
  const price = async (xs: ShiftEntry[]) => (data.pay ? Promise.all(xs.map(async x => ({ ...x, cost_cents: (await priceOf(x, x))?.now ?? 0 }))) : xs)
  const saved = async (go: () => Promise<string | null>) => { setBusy(true); if (tools.dirty && !(await tools.save())) { setBusy(false); return } const said = await go(); setBusy(false); if (said) { tools.reload(said); onClose() } }
  if (pane === 'give') return <OwnerSheet title={`Give ${first}'s shift to`} onClose={onClose}>
    <p style={para}>{dayShort(day)}, {timesOf(s)}.</p>
    <People q={{ date: day, from: minutes(s.start_time), to: minutes(s.start_time) + (Date.parse(s.end_time + 'Z') - Date.parse(s.start_time + 'Z')) / 60_000, role: s.role, outlet_id: site, shifts: shifts.filter(x => x.id !== s.id), exact: true }} pay={data.pay} verb="Give" not={shift.staff_member_id}
      onPick={p => put({ ...giveTo(s, { id: p.id, name: p.name, color: data.people.find(x => x.id === p.id)?.color }), cost_cents: p.cost_cents ?? 0 }, 'Changed on your draft.')} />
    <button type="button" style={{ ...btn(), width: '100%' }} onClick={() => setPane('main')}>Back</button>
  </OwnerSheet>
  if (pane !== 'main') return <OwnerSheet title={`${PANES[pane]}: ${first}, ${dayShort(day)}`} onClose={onClose}>
    {pane === 'parts' && <PartsPane s={shift} areas={areas} onBack={() => setPane('main')} onKeep={x => void price([x]).then(([y]) => put({ ...y, confirmed_by_staff: false }, 'The parts are on your draft.'))} />}
    {pane === 'copy' && <CopyPane s={shift} data={data} shifts={shifts} week={week} site={site} tools={tools} onBack={() => setPane('main')} onDone={onClose} onDraft={xs => void price(xs).then(ys => onChange([...shifts, ...ys], `${ys.length} ${ys.length === 1 ? 'copy is' : 'copies are'} on your draft. Not saved yet.`))} />}
    {pane === 'swap' && <SwapPane s={shift} data={data} shifts={shifts} onBack={() => setPane('main')} onSwap={(next, ids) => void price(next.filter(x => ids.includes(x.id))).then(ys => onChange(next.map(x => ys.find(y => y.id === x.id) ?? x), 'Swapped on your draft. Not saved yet.'))} />}
    {pane === 'absent' && <AbsentPane s={shift} p={who} owner={data.owner} tools={tools} onBack={() => setPane('main')} onDone={onClose} />}
    {pane === 'comment' && <CommentPane s={shift} onBack={() => setPane('main')} onKeep={notes => put({ ...shift, notes }, notes ? 'The comment is on your draft.' : 'The comment is off your draft.')} />}
  </OwnerSheet>
  const parts = shift.parts?.length ? partTimes(shift) : [], tool = (t: string, f: () => void, off = false) => <button type="button" disabled={off || busy} style={{ ...btn(), minHeight: 48, opacity: off || busy ? .45 : 1 }} onClick={f}>{t}</button>
  return <OwnerSheet title={`${first}, ${dayShort(day)}`} onClose={onClose}>
    {whyOf(s) && <p data-why style={{ ...para, marginTop: 6 }}><b style={{ color: L.text }}>Why Aria put it here:</b> {whyOf(s)}</p>}
    <p style={{ fontSize: 20, fontWeight: 700, margin: '6px 0 2px' }} aria-live="polite">{timesOf(s)}</p>
    <p style={{ ...para, marginTop: 0 }}>{[`${paidHours(s)} paid hours`, s.break_minutes ? `${s.break_minutes} minute break${s.break_at ? '' : ', no time set'}` : 'no break', s.area_name || s.role, cost && data.pay ? (changed ? costWords(cost.was, cost.now) : cost.now === null ? 'cost unknown, no pay rate on file' : `costs ${usd(cost.now)}`) : ''].filter(Boolean).map(cap).join('. ')}.
      {who && !shift.absent && <> The week: {hoursAgainst(+(weekHours(who.id, day, [...shifts.filter(x => x.id !== s.id && !x.absent), ...data.check.near]) + paidHours(s)).toFixed(1), who.wants)}.</>}</p>
    {parts.length > 0 && !changed && <p style={para}>{parts.map(p => `${cap(clock(p.from))} to ${clock(p.to)}, ${p.kind === 'break' ? 'break' : p.area_name ?? 'work'}`).join('. ')}.</p>}
    {shift.notes && <p style={{ ...para, color: L.text }}><b>Comment:</b> {shift.notes}</p>}
    {untouched(shift, shift.staff_member_id) && <p style={para}>From {first}’s repeating weeks. Change it here and the pattern leaves it alone.</p>}
    {shift.absent && <><p style={{ ...para, color: L.text, paddingLeft: 10, borderLeft: '3px solid ' + L.amber }}>Marked absent by {shift.absent.by}: {shift.absent.reason}. Nobody is on this shift now.</p>
      {shift.absent.leave_id && <p style={para}>Their time off stays on the Leave page if you undo this.</p>}
      <div style={row}>{data.owner && <button type="button" disabled={busy} style={{ ...btn(true), flex: 1, minHeight: 48 }} onClick={() => setCover(true)}>Find cover</button>}<button type="button" disabled={busy} style={{ ...btn(), flex: 1, minHeight: 48 }} onClick={() => void saved(async () => ((await send('/api/staff/roster/shift', 'POST', { action: 'back', week_start: day, shift_id: shift.id, staff_id: shift.staff_member_id })) ? `${first} is back on this shift. If you made an open shift for it, take that down.` : null))}>{tools.dirty ? 'Save and undo absent' : 'Undo absent'}</button></div></>}
    {shift.locked && <><p style={{ ...para, color: L.text }}>Locked. It cannot be moved, given away, swapped by staff or drafted over.</p><button type="button" style={{ ...btn(true), width: '100%', minHeight: 48 }} onClick={() => put({ ...shift, locked: false }, 'Unlocked on your draft.')}>Unlock it</button></>}
    {!fast && <>
      {problems.map(t => <p key={t} style={{ ...para, color: L.text, paddingLeft: 10, borderLeft: '3px solid ' + L.amber }}>{t}</p>)}
      {mine.filter(b => !(problems.length && ['on_leave', 'two_places'].includes(b.kind))).map(b => <div key={b.kind + b.text}><p style={{ ...para, color: L.text, paddingLeft: 10, borderLeft: '3px solid ' + L.amber }}>{b.text}</p>
        <div style={row}>{fixesFor(b.kind, s, shifts, data.check, data.check.near).map(f => <button key={f.label} type="button" style={btn()} onClick={() => apply(f)}>{f.label}</button>)}</div></div>)}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>{STEPS.map(([how, label]) => { const next = move(s, how), off = !week.includes(next.start_time.slice(0, 10)) || (next.start_time === s.start_time && next.end_time === s.end_time); return <button key={how} type="button" disabled={off} style={{ ...btn(), minHeight: 48, opacity: off ? .45 : 1 }} onClick={() => setS(next)}>{label}</button> })}</div>
      {changed ? <div style={row}><button type="button" style={{ ...btn(true), flex: 1, minHeight: 48 }} onClick={() => put({ ...s, cost_cents: cost?.now ?? shift.cost_cents, confirmed_by_staff: false }, 'Changed on your draft.')}>{problems.length ? 'Keep it anyway' : 'Keep it'}</button><button type="button" style={{ ...btn(), minHeight: 48 }} onClick={() => setS(shift)}>Put it back</button></div>
        : <><h3 style={{ fontSize: 15.5, margin: '16px 0 6px' }}>This shift</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {tool('Give it to someone', () => setPane('give'))}{tool('Swap', () => setPane('swap'), over)}
            {tool('Copy or repeat', () => setPane('copy'))}{tool('Parts and break', () => setPane('parts'))}
            {tool(shift.notes ? 'Change the comment' : 'Add a comment', () => setPane('comment'))}{tool('Lock it', () => put({ ...shift, locked: true }, 'Locked on your draft.'))}
            {tool('Mark absent', () => setPane('absent'))}{data.owner && tool(busy ? 'Moving…' : 'Move to open shifts', () => { if (confirm(`Take ${first} off and offer this shift to everyone who is free?${tools.dirty ? ' Your changes are saved first.' : ''}`)) void saved(async () => ((await send('/api/staff/cover', 'POST', { shift_id: shift.id, action: 'open' })) ? 'It is an open shift now. Staff who are free can ask for it.' : null)) }, over)}
            {tool('Edit everything', onMore)}{tool('Take it off', () => onChange(shifts.filter(x => x.id !== shift.id), 'Taken off your draft. Not saved yet.'))}
          </div></>}
    </>}
    {!shift.absent && <p style={para}>Changes stay on your draft until you save and publish.</p>}
    {cover && <CoverSheet id={shift.id} venue="" onClose={() => setCover(false)} onChanged={async () => { tools.reload('Covered.'); onClose() }} />}
  </OwnerSheet>
}
const minutes = (t: string) => Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16))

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
