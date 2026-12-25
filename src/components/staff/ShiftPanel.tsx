'use client'
/**
 * TEAM-6 — one shift, on the shift line: the same panel for a shift just drawn and one that was there. There is no "apply": letting go of a drag
 * changes the draft, and Undo takes it back. On a phone it is a sheet over the lower part of the screen; from 820px it stands beside the schedule,
 * so both can be used. Nothing here saves or sends, except the few tools that say so (absent, move to open shifts, copies onto later weeks).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { at, cantWork, clock, dayName, dayShort, fixesFor, hourCells, landing, minuteOf, move, paidHours, retime, timesOf, weekHours, type Fix } from '@/lib/staff/dayline'
import type { DayLineData } from '@/lib/staff/dayline-load'
import { hoursAgainst } from '@/lib/staff/hours-wanted'
import type { ShiftEntry } from '@/lib/staff/roster'
import { whyOf } from '@/lib/staff/auto-roster'
import { copyShift, giveTo, heldFast } from '@/lib/staff/shift-edits'
import { untouched } from '@/lib/staff/roster-pattern'
import { breakAt, edgesOf, endOf, hoursFor, lineOf, newLine, spareBreak, splitAt, toShift, typedEnd, typedStart, type Hours, type Line, type Usual } from '@/lib/staff/shift-line'
import { dropPart } from '@/lib/staff/shift-parts'
import { whyNotFree } from '@/lib/staff/who-is-free'
import { freeCheck } from '@/lib/staff/dayline'
import { btn, field, lab, para, row, send } from './hr-ui'
import { costWords, L, plain, usd } from './dayline-bits'
import { People, priceOf } from './DayLineSheets'
import { CoverSheet, OwnerSheet } from './NeedsYou'
import type { RuleBreach } from './RosterRuleCheck'
import ShiftLine from './ShiftLine'
import { AbsentPane, CopyPane, SwapPane, type RosterTools } from './ShiftTools'

const hm = (m: number) => `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
/** What the line shows of a shift. When it changes somewhere else (an undo, a drag on the schedule) the line is drawn again. */
const keyOf = (s: ShiftEntry) => JSON.stringify([s.id, s.start_time, s.end_time, s.break_minutes, s.break_at ?? null, s.parts ?? null, s.area_id ?? null])
const warn = { ...para, color: L.text, paddingLeft: 10, borderLeft: '3px solid ' + L.amber, margin: '6px 0' } as const, small = { ...btn(), minHeight: 44, padding: '0 12px' } as const
type Pane = 'copy' | 'swap' | 'absent' | null
export default function ShiftPanel({ shift, wide, fill, data, shifts, breaches, week, site, areas, usual, tools, start, fresh: isNew, shop, undo, onLive, onChange, onSettle, onEveryWeek, onClose }: {
  shift: ShiftEntry; wide: boolean; /** Beside the week grid: as tall as the grid, its own scroll. */ fill?: boolean; data: DayLineData; shifts: ShiftEntry[]; breaches: RuleBreach[]; week: string[]; site: string | null; areas: Array<{ id: string; name: string }>; usual: Usual[]; tools: RosterTools; start?: 'who' | 'words'; /** Just put down: it has no cost to compare with. */ fresh?: boolean; /** The hours the schedule is drawing for this day. */ shop: Hours; undo: (() => void) | null
  /** The shift as it is under the finger, for the ghost on its row. null = nothing is moving. */ onLive: (s: ShiftEntry | null) => void
  onChange: (next: ShiftEntry[], said?: string) => void; /** These just changed: work out what they cost now. */ onSettle: (xs: ShiftEntry[]) => void; onEveryWeek: (() => void) | null; onClose: () => void
}) {
  const fast = heldFast(shift), [line, setLine] = useState<Line>(() => lineOf(shift)), [live, setLive] = useState<Line | null>(null), [hours, setHours] = useState<Hours | null>(null), [picked, setPicked] = useState<{ i: number; at: number } | null>(null), [who, setWho] = useState(start === 'who'), [find, setFind] = useState(''), [more, setMore] = useState(false), [words, setWords] = useState(start === 'words'), [pane, setPane] = useState<Pane>(null), [cover, setCover] = useState(false), [busy, setBusy] = useState(false)
  const first0 = useRef(shift), mine = useRef(keyOf(shift)), [cost, setCost] = useState<{ was: number | null; now: number | null } | null>(null), box = useRef<HTMLDivElement>(null)
  useEffect(() => { const k = keyOf(shift); if (k === mine.current) return; mine.current = k; setLine(lineOf(shift)); setPicked(null) }, [shift])
  const spare = spareBreak(shift), l = live ?? line, day = l.day, now = useMemo(() => (live ? toShift(live, shift, spare) : shift), [live, shift, spare]), person = data.people.find(p => p.id === shift.staff_member_id), first = person?.first ?? shift.staff_name.split(' ')[0]
  const need = data.needs.find(x => x.date === day), hs = hours ?? hoursFor(line, shop)
  const others = shifts.filter(s => s.id !== shift.id), all = [...others.filter(s => s.staff_member_id === shift.staff_member_id), ...data.check.near.filter(s => s.staff_member_id === shift.staff_member_id)]
  const ground = {
    cant: cantWork(data.check.unavailable, shift.staff_member_id, day), others: all.map(s => ({ from: minuteOf(day, s.start_time), to: minuteOf(day, s.end_time) })).filter(o => o.to > hs.from * 60 && o.from < hs.to * 60),
    away: data.away.filter(a => a.staff_id === shift.staff_member_id && day >= a.from && day <= a.to).map(a => ({ from: a.part ? minuteOf(day, `${day}T${a.part.from}`) : 0, to: a.part ? minuteOf(day, `${day}T${a.part.to}`) : 1440, word: a.word, asked: a.asked })),
  }
  const cells = hourCells(day, hs.from, Math.min(24, hs.to), [...others, now], need), known = cells.some(c => c.need !== null)
  const problems = person && !shift.absent ? landing(now, shifts, data.check, person) : [], found = live ? [] : breaches.filter(b => b.shift_id === shift.id && !(problems.length && ['on_leave', 'two_places'].includes(b.kind)))

  // What it costs, a moment after it stops moving. Unknown stays unknown.
  const priceKey = JSON.stringify([now.start_time, now.end_time, now.break_minutes, now.staff_member_id])
  useEffect(() => {
    if (!data.pay || shift.absent) return
    let on = true; const t = setTimeout(() => void priceOf(first0.current, now).then(c => { if (on && c) setCost(c) }), 220)
    return () => { on = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- priced when the times or the person change
  }, [priceKey])

  const put = (x: ShiftEntry, said?: string) => { mine.current = keyOf(x); onChange(shifts.map(s => (s.id === x.id ? x : s)), said); onSettle([x]) }
  const keep = (next: Line) => { setLive(null); onLive(null); setLine(next); const x = toShift(next, shift, spare), moved = x.start_time !== shift.start_time || x.end_time !== shift.end_time || x.break_minutes !== shift.break_minutes; if (keyOf(x) !== keyOf(shift)) put({ ...x, ...(moved ? { cost_cents: 0, confirmed_by_staff: false } : {}) }) }
  const show = (next: Line) => { setLive(next); onLive({ ...toShift(next, shift, spare), confirmed_by_staff: false }) }
  const fresh = (x: ShiftEntry, said?: string) => { setLine(lineOf(x)); setPicked(null); setHours(null); put(x, said) }
  const apply = (f: Fix) => (f.to === 'give' ? setWho(true) : fresh({ ...(f.to === 'break' ? { ...shift, break_minutes: f.minutes, break_at: null, parts: null, hours: paidHours({ ...shift, break_minutes: f.minutes }) } : retime(shift, f.start, f.end)), cost_cents: 0, confirmed_by_staff: false }))
  const saved = async (go: () => Promise<string | null>) => { setBusy(true); if (tools.dirty && !(await tools.save())) { setBusy(false); return } const said = await go(); setBusy(false); if (said) { tools.reload(said); onClose() } }
  const turn = (how: 'day_before' | 'day_after') => { const x = move(shift, how); return week.includes(x.start_time.slice(0, 10)) ? x : null }

  // The same shift on the other days of the week, on or off with a tap.
  const twin = (d: string) => others.find(s => s.staff_member_id === shift.staff_member_id && s.start_time.slice(0, 10) === d && s.start_time.slice(11, 16) === shift.start_time.slice(11, 16) && s.end_time.slice(11, 16) === shift.end_time.slice(11, 16) && !s.locked && !s.absent)
  const check = freeCheck(shifts, data.check), blocked = (d: string) => { const x = copyShift(shift, d, null, 'x'); return whyNotFree(shift.staff_member_id, x.start_time, x.end_time, check, [], x.break_minutes) }
  const repeat = (d: string) => { const t = twin(d); if (t) onChange(shifts.filter(s => s.id !== t.id), `${dayName(d)} is off.`); else { const c = copyShift(shift, d, null, crypto.randomUUID()); onChange([...shifts, c], `${dayName(d)} too.`); onSettle([c]) } }

  const part = picked ? l.parts[picked.i] : l.parts.length === 1 ? l.parts[0] : null, pi = picked?.i ?? 0, e = edgesOf(l), rooms = [...areas, ...l.parts.filter(p => p.area_id && !areas.some(a => a.id === p.area_id)).map(p => ({ id: p.area_id!, name: p.area_name ?? 'Another area' }))]
  const jobs = [...new Set([shift.role, person?.job, ...data.people.map(p => p.job)].filter((j): j is string => !!j && j !== 'No job set' && j !== 'Not on your team list now'))]
  const partArea = (i: number, id: string) => keep({ ...line, parts: line.parts.map((p, j) => (j === i ? { ...p, area_id: id || null, area_name: rooms.find(a => a.id === id)?.name ?? null } : p)) })
  /** A change of job for the last stretch of work: it is cut in half, so the shift keeps its length. */
  const lastWork = line.parts.reduce((at_, p, i) => (p.kind === 'work' ? i : at_), 0), withBreak = breakAt(line, e[partIndexOfLongest(line)] + line.parts[partIndexOfLongest(line)].min / 2, 30), withChange = splitAt(line, edgesOf(line)[lastWork] + line.parts[lastWork].min / 2)
  const area = (id: string) => keep({ ...line, parts: line.parts.map((p, i) => (p.kind === 'work' && (picked ? i === pi : true) ? { ...p, area_id: id || null, area_name: rooms.find(a => a.id === id)?.name ?? null } : p)) })
  const over = day < data.today, afterHours = person ? +(weekHours(person.id, day, [...others, ...data.check.near]) + paidHours(now)).toFixed(1) : null, brk = l.parts.filter(p => p.kind === 'break').reduce((t, p) => t + p.min, 0) + spare
  const money = data.pay && cost ? (cost.now === null ? 'cost unknown, no pay rate on file' : `${usd(cost.now)}${!isNew && cost.was !== null && cost.was !== cost.now ? `, ${costWords(cost.was, cost.now)}` : ''}`) : data.pay ? 'working out the cost' : ''
  const tool = (t: string, f: () => void, off = false) => <button type="button" disabled={off || busy} style={{ ...btn(), minHeight: 46, opacity: off || busy ? .45 : 1 }} onClick={f}>{t}</button>

  const body: ReactNode = <>
    {fast ? <><p style={{ fontSize: 20, fontWeight: 700, margin: '4px 0' }}>{timesOf(shift)}</p></> : <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '2px 0 0' }}>
      <TimeBox id="shift-start" label="Start time" value={hm(l.start)} set={v => keep(typedStart(line, v))} /><span style={{ color: L.muted }}>to</span>
      <TimeBox id="shift-end" label="Finish time" value={hm(endOf(l))} set={v => keep(typedEnd(line, v))} />{endOf(l) > 1440 && <span style={{ fontSize: 14, color: L.muted }}>next morning</span>}
    </div>}
    <ShiftLine line={l} hours={hs} ground={ground} cells={cells} picked={picked} held={!!fast} onPick={setPicked} onHours={setHours} onLive={show} onDone={keep} />
    <p data-live role="status" style={{ fontSize: 15, lineHeight: 1.45, margin: '6px 0 0', fontVariantNumeric: 'tabular-nums' }}><b style={{ whiteSpace: 'nowrap' }}>{paidHours(now)} paid hours</b>, <span style={{ whiteSpace: 'nowrap' }}>{timesOf(now)}</span>, <span style={{ whiteSpace: 'nowrap' }}>{brk ? `${brk} min break` : 'no break'}</span>{money ? <>, <span data-testid={cost ? 'shift-cost' : undefined} data-cents={cost ? cost.now ?? 'unknown' : undefined}>{money}</span></> : ''}.{afterHours !== null && !shift.absent && <span style={{ color: L.muted }}> {first}’s week: {person!.wants && (person!.wants.min !== null || person!.wants.max !== null) ? hoursAgainst(afterHours, person!.wants) : `${afterHours} h${person!.agreed !== null ? ` of ${person!.agreed} agreed` : ''}`}.</span>}</p>
    {!fast && problems.map(t => <p key={t} style={warn}>{t}</p>)}
    {!fast && found.map(b => <div key={b.kind + b.text}><p style={warn}>{b.text}</p><div style={{ ...row, marginTop: 4 }}>{fixesFor(b.kind, shift, shifts, data.check, data.check.near).filter(f => f.to !== 'give').map(f => <button key={f.label} type="button" style={small} onClick={() => apply(f)}>{f.label}</button>)}</div></div>)}
    {ground.away.map((a, i) => <p key={i} style={{ ...para, margin: '6px 0 0' }}>{a.asked ? 'Asked for leave' : a.word}{a.to - a.from < 1440 ? `, ${clock(a.from)} to ${clock(a.to)}` : ''}.</p>)}

    {shift.absent && <><p style={warn}>Marked absent by {shift.absent.by}: {shift.absent.reason}. Nobody is on this shift now.</p>{shift.absent.leave_id && <p style={para}>Their time off stays on the Leave page if you undo this.</p>}
      <div style={row}>{data.owner && <button type="button" disabled={busy} style={{ ...btn(true), flex: 1, minHeight: 48 }} onClick={() => setCover(true)}>Find cover</button>}<button type="button" disabled={busy} style={{ ...btn(), flex: 1, minHeight: 48 }} onClick={() => void saved(async () => ((await send('/api/staff/roster/shift', 'POST', { action: 'back', week_start: day, shift_id: shift.id, staff_id: shift.staff_member_id })) ? `${first} is back on this shift. If you made an open shift for it, take that down.` : null))}>{tools.dirty ? 'Save and undo absent' : 'Undo absent'}</button></div></>}
    {shift.locked && <><p style={{ ...para, color: L.text }}>Locked. It cannot be moved, given away, swapped by staff or drafted over.</p><button type="button" style={{ ...btn(true), width: '100%', minHeight: 48 }} onClick={() => put({ ...shift, locked: false }, 'Unlocked.')}>Unlock it</button></>}

    {!fast && <>
      {/* TEAM-7 — the parts of the shift in words, in order: each stretch of work with its job, and each break. The same parts are on the line above. */}
      <div role="group" aria-label="Parts of the shift" style={{ marginTop: 8 }}>
        {l.parts.map((p, i) => <div key={i} data-testid="shift-part" data-kind={p.kind} data-min={p.min} data-job={p.kind === 'work' ? p.area_id ?? '' : undefined} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 38, fontSize: 14, borderTop: i ? '1px solid ' + L.line : undefined }}>
          <span style={{ flex: '0 0 128px', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{timesOf({ start_time: at(day, e[i]), end_time: at(day, e[i + 1]) })}</span>
          {p.kind === 'break' ? <><span style={{ flex: 1, color: L.muted }}>Break, {p.min} min</span><button type="button" className="m-tap-ok" aria-label="Take this break out" style={{ ...btn(), minHeight: 32, width: 32, padding: 0 }} onClick={() => { keep({ ...line, parts: dropPart(line.parts, i) }); setPicked(null) }}>✕</button></>
            : rooms.length ? <select data-testid="shift-part-job" aria-label={`Job from ${clock(e[i])}`} className="m-tap-ok" value={p.area_id ?? ''} onChange={x => partArea(i, x.target.value)} style={{ ...field, flex: 1, minWidth: 0, minHeight: 34, height: 34, marginTop: 0, padding: '0 8px', fontSize: 14 }}><option value="">Any area</option>{rooms.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select> : <span style={{ flex: 1, color: L.muted }}>Work</span>}
        </div>)}
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}><button type="button" className="m-tap-ok" data-testid="shift-add-part" data-kind="break" disabled={!withBreak} style={{ ...btn(), flex: 1, minHeight: 36, opacity: withBreak ? 1 : .45 }} onClick={() => { if (withBreak) { keep(withBreak); setPicked(null) } }}>+ Break</button><button type="button" className="m-tap-ok" data-testid="shift-add-part" data-kind="job-change" disabled={!withChange || !rooms.length} title={rooms.length ? undefined : 'Add your areas in Roster rules first'} style={{ ...btn(), flex: 1, minHeight: 36, opacity: withChange && rooms.length ? 1 : .45 }} onClick={() => { if (withChange) { keep(withChange); setPicked(null) } }}>+ Change of job</button></div>
      </div>
      {picked && part && <div data-part style={{ marginTop: 8, padding: '8px 10px', borderRadius: 12, background: L.up }}>
        <b style={{ fontSize: 14.5 }}>{part.kind === 'break' ? 'Break' : 'This part'}, {clock(e[pi])} to {clock(e[pi + 1])}</b>
        <div style={{ ...row, marginTop: 6, alignItems: 'center' }}>
          {part.kind === 'work' && breakAt(line, picked.at) && <button type="button" style={small} onClick={() => { keep(breakAt(line, picked.at)!); setPicked(null) }}>Break here</button>}
          {part.kind === 'work' && splitAt(line, picked.at) && <button type="button" style={small} onClick={() => keep(splitAt(line, picked.at)!)}>Split here</button>}
          {part.kind === 'break' && <button type="button" style={small} onClick={() => { keep({ ...line, parts: dropPart(line.parts, pi) }); setPicked(null) }}>Take the break out</button>}
          {part.kind === 'work' && l.parts.length > 1 && dropPart(line.parts, pi) !== line.parts && <button type="button" style={small} onClick={() => { keep({ ...line, parts: dropPart(line.parts, pi) }); setPicked(null) }}>Join it up</button>}
        </div></div>}

      {usual.length > 0 && <div role="group" aria-label="Usual shifts" style={{ display: 'flex', gap: 8, overflowX: 'auto', margin: '10px 0 0', paddingBottom: 2 }}>{usual.map(u => { const on = u.start === hm(line.start) && u.end === hm(endOf(line)); return <button key={u.start + u.end} type="button" aria-pressed={on} style={{ ...btn(on), flexShrink: 0, padding: '0 14px', borderRadius: 99 }} onClick={() => { const a = minuteOf(day, `${day}T${u.start}`), z = minuteOf(day, `${day}T${u.end}`), x = newLine(day, a, z <= a ? z + 1440 : z, u.break_minutes), one = line.parts.find(p => p.kind === 'work'); setHours(null); setPicked(null); keep({ ...x, parts: x.parts.map(p => (p.kind === 'work' ? { ...p, area_id: one?.area_id ?? null, area_name: one?.area_name ?? null } : p)) }) }}>{timesOf({ start_time: `${day}T${u.start}:00`, end_time: at(day, minuteOf(day, `${day}T${u.end}`) + (u.end <= u.start ? 1440 : 0)) })}</button> })}</div>}

      <div style={{ marginTop: 10 }}><button type="button" aria-expanded={who} onClick={() => setWho(v => !v)} style={{ ...btn(), width: '100%', minHeight: 48, justifyContent: 'space-between' }}><span><b>{person?.name ?? shift.staff_name}</b></span><span style={{ color: L.muted, fontWeight: 500 }}>{who ? 'Keep them' : 'Give it to someone else'}</span></button>
        {who && <div style={{ border: '1px solid ' + L.line, borderRadius: 12, padding: '8px 10px', marginTop: 6 }}><input type="search" value={find} onChange={x => setFind(x.target.value)} placeholder="Find a name" aria-label="Find a name" style={{ ...field, marginTop: 0 }} />
          <People find={find} q={{ date: day, from: line.start, to: endOf(line), role: shift.role, outlet_id: site, shifts: others, exact: true }} pay={data.pay} verb="Give" not={shift.staff_member_id} onPick={p => { put({ ...giveTo(shift, { id: p.id, name: p.name, color: data.people.find(x => x.id === p.id)?.color }), cost_cents: p.cost_cents ?? 0 }, `${p.name} has it now.`); setWho(false); setFind('') }} /></div>}</div>

      <div role="group" aria-label="The same shift on other days" style={{ marginTop: 10 }}><span style={{ fontSize: 14, color: L.muted }}>Same shift on</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4, marginTop: 4 }}>{week.map(d => { const own = d === day, on = own || !!twin(d), why = on ? null : blocked(d); return <button key={d} type="button" aria-pressed={on} disabled={own || !!why} title={why ? `${first} ${why}` : undefined} aria-label={`${dayName(d)}${why ? `, ${why}` : ''}`} onClick={() => repeat(d)} style={{ ...btn(on), padding: 0, minHeight: 44, fontWeight: 600, opacity: why ? .4 : 1, ...(why ? { textDecoration: 'line-through' } : {}) }}>{dayName(d).slice(0, 3)}</button> })}</div></div>

      <div style={{ display: 'grid', gridTemplateColumns: rooms.length && !picked && l.parts.filter(p => p.kind === 'work').length > 0 ? '1fr 1fr' : '1fr', gap: 10 }}>
        {rooms.length > 0 && !picked && <label style={lab}>Area<select value={new Set(l.parts.filter(p => p.kind === 'work').map(p => p.area_id ?? '')).size > 1 ? 'mixed' : l.parts[0].area_id ?? ''} onChange={x => area(x.target.value)} style={field}><option value="">Any area</option>{new Set(l.parts.filter(p => p.kind === 'work').map(p => p.area_id ?? '')).size > 1 && <option value="mixed" disabled>One for each part</option>}{rooms.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
        <label style={lab}>Job<select value={shift.role ?? ''} onChange={x => put({ ...shift, role: x.target.value || null })} style={field}><option value="">No job set</option>{jobs.map(j => <option key={j} value={j}>{j}</option>)}</select></label>
      </div>
      <button type="button" aria-expanded={words} style={{ ...plain, minHeight: 44, fontSize: 14.5, textDecoration: 'underline', marginTop: 4 }} onClick={() => setWords(v => !v)}>{shift.notes || shift.tasks?.some(t => !t.list) ? 'Comment and jobs to do' : 'Add a comment or jobs to do'}</button>
      {!words && shift.notes && <p style={{ ...para, margin: 0, color: L.text }}>{shift.notes}</p>}
      {words && <><label style={{ ...lab, marginTop: 0 }}>Comment, for them to read<textarea key={'n' + shift.id} defaultValue={shift.notes ?? ''} rows={2} maxLength={300} onBlur={x => { const v = x.target.value.trim() || null; if (v !== (shift.notes ?? null)) put({ ...shift, notes: v }) }} style={{ ...field, resize: 'vertical' }} /></label>
        <label style={lab}>Jobs to do, one on each line<textarea key={'t' + shift.id} defaultValue={(shift.tasks ?? []).filter(t => !t.list).map(t => t.title).join('\n')} rows={2} onBlur={x => { const own = x.target.value.split('\n').map(t => t.trim()).filter(Boolean).slice(0, 15), was = (shift.tasks ?? []).filter(t => !t.list); if (own.join('\n') !== was.map(t => t.title).join('\n')) put({ ...shift, tasks: [...(shift.tasks ?? []).filter(t => t.list), ...own.map(title => was.find(t => t.title === title) ?? { id: crypto.randomUUID(), title, done_at: null })] }) }} style={{ ...field, resize: 'vertical' }} /></label></>}
      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}><button type="button" aria-expanded={more} style={{ ...btn(), flex: 1, minHeight: 46 }} onClick={() => setMore(v => !v)}>{more ? 'Less' : 'More'}</button><button type="button" style={{ ...btn(), flex: 1, minHeight: 46 }} onClick={() => { onClose(); onChange(others, `${first} is off this shift.`) }}>Take it off</button></div>
      {more && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
        {tool('Swap', () => setPane('swap'), over)}{tool('Copy to other weeks', () => setPane('copy'))}
        {tool('Lock it', () => put({ ...shift, locked: true }, 'Locked.'))}{tool('Mark absent', () => setPane('absent'))}
        {data.owner && tool(busy ? 'Moving…' : 'Move to open shifts', () => { if (confirm(`Take ${first} off and offer this shift to everyone who is free?${tools.dirty ? ' Your changes are saved first.' : ''}`)) void saved(async () => ((await send('/api/staff/cover', 'POST', { shift_id: shift.id, action: 'open' })) ? 'It is an open shift now. Staff who are free can ask for it.' : null)) }, over)}
        {onEveryWeek && tool('Every week', onEveryWeek)}
      </div>}
      {whyOf(shift) && <p data-why style={para}><b style={{ color: L.text }}>Why Aria put it here:</b> {whyOf(shift)}</p>}
      {untouched(shift, shift.staff_member_id) && <p style={para}>From {first}’s repeating weeks. Change it here and the pattern leaves it alone.</p>}
      {known && <p style={{ ...para, fontSize: 14 }}>On the line: the shade is people on, the amber line is people needed.</p>}
    </>}
  </>
  const before = fast ? null : turn('day_before'), after = fast ? null : turn('day_after'), title = `${first}, ${dayShort(day)}`, short = `${first}, ${dayName(day).slice(0, 3)} ${Number(day.slice(8))}`
  useEffect(() => { const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && !pane && !cover) onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose, pane, cover])
  useEffect(() => { box.current?.focus({ preventScroll: true }); document.body.dataset.shiftOpen = ''; return () => { delete document.body.dataset.shiftOpen } }, [])
  const head = <div style={{ display: 'flex', alignItems: 'center', gap: 4, position: 'sticky', top: 0, background: 'var(--team-card, #16211b)', zIndex: 2, padding: '8px 0 4px' }}>
    {!fast && <button type="button" aria-label="The day before" disabled={!before} style={{ ...btn(), width: 44, padding: 0, opacity: before ? 1 : .35 }} onClick={() => before && fresh({ ...before, cost_cents: 0, confirmed_by_staff: false })}>‹</button>}
    <h2 style={{ flex: 1, minWidth: 0, fontSize: 17, fontWeight: 700, margin: 0, textAlign: fast ? 'left' : 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{short}</h2>
    {!fast && <button type="button" aria-label="The day after" disabled={!after} style={{ ...btn(), width: 44, padding: 0, opacity: after ? 1 : .35 }} onClick={() => after && fresh({ ...after, cost_cents: 0, confirmed_by_staff: false })}>›</button>}
    {undo && <button type="button" aria-label="Undo" title="Undo" style={{ ...btn(), width: 44, padding: 0 }} onClick={undo}><svg aria-hidden width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 4 3 8l4 4" /><path d="M3 8h9a5 5 0 0 1 0 10H8" /></svg></button>}
    <button type="button" data-testid="shift-panel-done" style={{ ...btn(true), padding: '0 16px' }} onClick={onClose}>Done</button>
  </div>
  return <>
    {!wide && <div aria-hidden onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 1150 }} />}
    <div ref={box} tabIndex={-1} role="dialog" aria-modal={!wide} aria-label={title} data-shift-panel data-testid="shift-panel" data-shift-id={shift.id} style={{ background: 'var(--team-card, #16211b)', color: L.text, outline: 'none', overflowY: 'auto', overscrollBehavior: 'contain', fontSize: 15, boxSizing: 'border-box', ...(wide ? { width: 388, flexShrink: 0, zIndex: 1160, position: 'sticky', ...(fill ? { alignSelf: 'stretch', minHeight: 0 } : { top: 8, alignSelf: 'flex-start', maxHeight: 'calc(100vh - 230px)' }), borderRadius: fill ? 0 : 14, border: '1px solid ' + L.line, padding: '0 14px 16px' } : { position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 1160, height: '62dvh', borderRadius: '18px 18px 0 0', borderTop: '1px solid ' + L.line, boxShadow: '0 -12px 40px var(--team-shade, rgba(0,0,0,.55))', padding: '0 14px calc(18px + env(safe-area-inset-bottom))' }) }}>{head}{body}</div>
    {pane && <OwnerSheet title={`${pane === 'copy' ? 'Copy' : pane === 'swap' ? 'Swap' : 'Mark absent'}: ${title}`} onClose={() => setPane(null)}>
      {pane === 'copy' && <CopyPane s={shift} data={data} shifts={shifts} week={week} site={site} tools={tools} onBack={() => setPane(null)} onDone={() => { setPane(null); onClose() }} onDraft={xs => { onChange([...shifts, ...xs], `${xs.length} ${xs.length === 1 ? 'copy is' : 'copies are'} on your draft.`); onSettle(xs) }} />}
      {pane === 'swap' && <SwapPane s={shift} data={data} shifts={shifts} onBack={() => setPane(null)} onSwap={(next, ids) => { onClose(); onChange(next, 'Swapped on your draft.'); onSettle(next.filter(x => ids.includes(x.id))) }} />}
      {pane === 'absent' && <AbsentPane s={shift} p={person} owner={data.owner} tools={tools} onBack={() => setPane(null)} onDone={() => { setPane(null); onClose() }} />}
    </OwnerSheet>}
    {cover && <CoverSheet id={shift.id} venue="" onClose={() => setCover(false)} onChanged={async () => { tools.reload('Covered.'); onClose() }} />}
  </>
}
const partIndexOfLongest = (l: Line) => l.parts.reduce((b, p, i) => (p.kind === 'work' && (l.parts[b].kind !== 'work' || p.min > l.parts[b].min) ? i : b), 0)
const time: React.CSSProperties = { ...field, width: 'auto', flex: '0 1 132px', minWidth: 0, minHeight: 44, marginTop: 0, padding: '4px 8px', fontSize: 18, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }
/** A typed time counts when it is finished: on Enter or on leaving the box, so typing 10 does not go through 1. A phone's own time picker is finished when it closes. */
function TimeBox({ id, label, value, set }: { id: string; label: string; value: string; set: (v: string) => void }) {
  const [t, setT] = useState(value), done = () => { if (t && t !== value) set(t); else setT(value) }
  useEffect(() => { setT(value) }, [value])
  return <input data-testid={id} type="time" aria-label={label} value={t} onChange={e => { setT(e.target.value); if (e.target.value && window.matchMedia('(pointer: coarse)').matches) set(e.target.value) }} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); done() } }} style={time} />
}
