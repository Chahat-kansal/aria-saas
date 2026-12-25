'use client'
/** TEAM-7 — what the drawer shows about the week on screen: what is wrong and one tap to it, who can come, each day's hours and wages, and the shape of the week. */
import { Fragment, useEffect, useMemo, useState } from 'react'
import { clock, dayName, dayShort, fixesFor, hourCells, hoursShown, minuteOf, onIn, areaNeed, paidHours, shortStretches, timesOf, type Fix } from '@/lib/staff/dayline'
import type { DayLineData, LineCandidate } from '@/lib/staff/dayline-load'
import type { ShiftEntry } from '@/lib/staff/roster'
import type { PricedDay } from '@/lib/staff/roster-price'
import { RULE_WORD } from '@/lib/staff/schedule-grid'
import { inOneArea } from '@/lib/staff/schedule-moves'
import { runRead } from '@/lib/query/client'
import { useRead } from '@/lib/query/use-read'
import type { RuleBreach } from './RosterRuleCheck'

const T = { text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--team-line, rgba(232,237,231,.14))', amber: 'var(--team-warn, #F2C078)' }, cell: React.CSSProperties = { padding: '4px 8px', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }
const small: React.CSSProperties = { minHeight: 30, padding: '0 10px', borderRadius: 7, border: '1px solid var(--team-line, rgba(232,237,231,.3))', background: 'transparent', color: T.text, font: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }

export function ProblemList({ breaches, shifts, data, onGo, onFix }: { breaches: RuleBreach[]; shifts: ShiftEntry[]; data: DayLineData; onGo: (shiftId: string) => void; onFix: (s: ShiftEntry, f: Fix) => void }) {
  if (!breaches.length) return null
  const sorted = [...breaches].sort((a, b) => (a.level === b.level ? a.date.localeCompare(b.date) : a.level === 'breach' ? -1 : 1))
  return <ul aria-label="Problems this week" style={{ listStyle: 'none', margin: '0 0 12px', padding: 0, fontSize: 13.5, color: T.text }}>{sorted.map((b, i) => { const s = b.shift_id ? shifts.find(x => x.id === b.shift_id) : undefined
    return <li key={i} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 10px', padding: '5px 0', borderTop: i ? '1px solid ' + T.line : undefined }}>
      <span style={{ width: 74, flexShrink: 0, fontWeight: 700, color: b.level === 'breach' ? T.amber : T.muted }}>{b.kind === 'cover' ? 'Cover' : b.kind === 'under_18' ? 'Under 18' : RULE_WORD[b.kind] ?? 'Check'}</span><span style={{ flex: '1 1 260px', minWidth: 0, lineHeight: 1.4 }}>{b.text}</span>
      {s && !s.locked && !s.absent && fixesFor(b.kind, s, shifts, data.check, data.check.near).slice(0, 1).map(f => <button key={f.label} type="button" className="m-tap-ok" style={small} onClick={() => onFix(s, f)}>{f.label}</button>)}
      {s && <button type="button" className="m-tap-ok" style={small} onClick={() => onGo(s.id)}>Show it</button>}
    </li> })}</ul>
}

export type CoverAsk = { k: 'shift'; id: string } | { k: 'gap'; date: string; from: number; to: number; words: string; role: string | null }
type Who = { start: string; end: string; break_minutes: number; people: LineCandidate[] }
export function WhoCanCome({ ask, data, shifts, site, phones: want, touch, onAsk, onGive, onPut }: { ask: CoverAsk | null; data: DayLineData; shifts: ShiftEntry[]; site: string | null; /** Look the numbers up: only while this is on screen. */ phones: boolean; touch: boolean; onAsk: (a: CoverAsk | null) => void; onGive: (s: ShiftEntry, p: LineCandidate) => void; onPut: (p: LineCandidate, start: string, end: string, brk: number, role: string | null) => void }) {
  // On a phone the shift's list is on the sheet; the card in the page behind it must not draw the same people a second time.
  const s = ask?.k === 'shift' && !(touch && !want) ? shifts.find(x => x.id === ask.id) ?? null : null, others = useMemo(() => (s ? shifts.filter(x => x.id !== s.id) : shifts), [shifts, s])
  const q = s ? { date: s.start_time.slice(0, 10), from: minuteOf(s.start_time.slice(0, 10), s.start_time), to: minuteOf(s.start_time.slice(0, 10), s.end_time), role: s.role ?? null, exact: true } : ask?.k === 'gap' ? { date: ask.date, from: ask.from, to: ask.to, role: ask.role, exact: false } : null, key = JSON.stringify(q)
  const [w, setW] = useState<Who | null | 'failed'>(null), phones = useRead<{ phones: Record<string, string> }>(data.owner && want && q ? '/api/staff/roster/dayline?phones=1' : null, { what: 'phone numbers', quiet: true }).data?.phones
  // eslint-disable-next-line react-hooks/exhaustive-deps -- asked again when the time changes, not on every edit of the roster
  useEffect(() => { if (!q) return; let on = true; setW(null); runRead<Who>('/api/staff/roster/dayline', { body: { action: 'who', ...q, outlet_id: site, shifts: others } }).then(r => { if (on) setW(r) }).catch(() => { if (on) setW('failed') }); return () => { on = false } }, [key, s?.staff_member_id])
  const gaps = useMemo(() => { const days = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(data.week + 'T12:00:00Z') + i * 86_400_000).toISOString().slice(0, 10)), r = hoursShown(days, shifts, data.needs); return days.filter(d => d >= data.today).flatMap(d => { const n = data.needs.find(x => x.date === d); return shortStretches(hourCells(d, r.from, r.to, shifts, n)).map(x => ({ date: d, x, role: n?.hours?.find(h => h.hour * 60 === x.from)?.role ?? null })) }) }, [shifts, data])
  if (!q) return <div style={{ fontSize: 14, color: T.text }}>
    <p style={{ margin: '0 0 8px', lineHeight: 1.45 }}>Point at a shift and press the small phone on it, or pick a time that is short of people.</p>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{gaps.map(g => <button key={g.date + g.x.from} type="button" className="m-tap-ok" style={small} onClick={() => onAsk({ k: 'gap', date: g.date, from: g.x.from, to: g.x.to, words: g.x.words, role: g.role })}>{dayName(g.date).slice(0, 3)}: {g.x.words}</button>)}</div>
    {!gaps.length && <p style={{ margin: 0, color: T.muted }}>{data.needs.some(n => n.hours) ? 'No hour still to come is short of people.' : 'What each hour needs is not known for this week.'}</p>}
  </div>
  const free = w && w !== 'failed' ? w.people.filter(p => !p.busy && p.id !== s?.staff_member_id) : [], busy = w && w !== 'failed' ? w.people.filter(p => p.busy && p.id !== s?.staff_member_id) : [], long = w && w !== 'failed' ? paidHours({ start_time: w.start, end_time: w.end, break_minutes: w.break_minutes }) : 0, agreed = (id: string) => data.people.find(p => p.id === id)?.agreed ?? null, tall = { ...small, minHeight: touch ? 44 : 30 }
  return <div style={{ fontSize: 13.5, color: T.text }}>
    <p style={{ margin: '0 0 6px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 14.5 }}><b>{s ? `Instead of ${s.staff_name}, ${dayShort(q.date)}, ${timesOf(s)}` : `${dayShort(q.date)}, ${ask?.k === 'gap' ? ask.words : ''}`}</b>{w && w !== 'failed' && !s && <span style={{ color: T.muted }}>The shift would be {timesOf({ start_time: w.start, end_time: w.end })}.</span>}<button type="button" className="m-tap-ok" style={tall} onClick={() => onAsk(null)}>Another time</button></p>
    {w === null ? <p role="status" style={{ color: T.muted }}>Checking who is free…</p> : w === 'failed' ? <p role="alert">Who is free could not be checked. Try again in a moment.</p> : <>
      {free.map((p, i) => { const a = agreed(p.id), after = +(p.hours_week + long).toFixed(1), num = phones?.[p.id]
        return <div key={p.id} data-testid="cover-person" data-staff-id={p.id} data-overtime={p.over_38 ? 'yes' : 'no'} data-cost-cents={p.cost_cents ?? 'unknown'} data-hours={p.hours_week} data-agreed={a ?? 'unknown'} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 14px', padding: '6px 0', borderTop: i ? '1px solid ' + T.line : undefined }}>
          <b style={{ flex: '1 1 150px', minWidth: 0 }}>{p.name}</b>
          {data.owner && <span data-testid="cover-phone" style={{ width: 104, fontVariantNumeric: 'tabular-nums' }}>{phones ? num ?? 'no number' : '…'}</span>}
          <span style={{ width: 190 }}>{+p.hours_week.toFixed(1)} h now, {after} with it{a !== null ? ` of ${a}` : ''}</span>
          <span style={{ width: 92, color: p.over_38 ? T.amber : T.muted, fontWeight: p.over_38 ? 700 : 400 }}>{p.over_38 ? 'Overtime' : 'No overtime'}</span>
          {data.pay && <span style={{ width: 78, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{p.cost_cents !== null ? `$${(p.cost_cents / 100).toFixed(2)}` : 'unknown'}</span>}
          <span style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>{num && <a data-testid="cover-call" href={`tel:${num}`} className="m-tap-ok" style={{ ...tall, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Call</a>}
            <button type="button" className="m-tap-ok" style={{ ...tall, background: 'var(--team-accent, #2D5240)', borderColor: 'var(--team-accent, #2D5240)' }} onClick={() => (s ? onGive(s, p) : onPut(p, w.start, w.end, w.break_minutes, q.role))}>{s ? 'Give it' : 'Put on'}</button></span>
        </div> })}
      {!free.length && <p>Nobody else is free then.</p>}
      {busy.length > 0 && <p style={{ margin: '8px 0 0', color: T.muted, lineHeight: 1.45 }}>Not free: {busy.map(p => `${p.name} (${p.busy})`).join(', ')}.</p>}
    </>}
  </div>
}

/** Each day: hours needed and a wage target against what is rostered, moving as the roster is edited. Unknown is said, never filled in. */
export function DayMoney({ days, shifts, data, priced, targetPct }: { days: string[]; shifts: ShiftEntry[]; data: DayLineData; priced: PricedDay[] | null; /** The owner's wage target, a share of sales. null = not set. */ targetPct: number | null }) {
  const usd = (c: number) => '$' + Math.round(c / 100).toLocaleString('en-AU')
  const rows = days.map(d => { const n = data.needs.find(x => x.date === d)?.hours, p = priced?.find(x => x.date === d), on = shifts.filter(s => !s.absent && s.start_time.slice(0, 10) === d), hours = +on.reduce((t, s) => t + paidHours(s), 0).toFixed(2), cost = !on.length ? 0 : p ? p.cost_cents : null, target = targetPct !== null && p && p.forecast_sales !== null ? Math.round(p.forecast_sales * targetPct) : null
    return { d, needed: n ? n.reduce((t, h) => t + h.people, 0) : null, hours, cost, target } })
  return <table data-keep-table aria-label="Hours and wages by day" style={{ borderCollapse: 'collapse', fontSize: 13.5, color: T.text, marginBottom: 12 }}><thead><tr style={{ color: T.muted }}>{['Day', 'Hours needed', 'Rostered', ...(data.pay ? ['Wage target', 'Wages'] : [])].map((h, i) => <th key={h} scope="col" style={{ ...cell, textAlign: i ? 'right' : 'left', fontWeight: 500 }}>{h}</th>)}</tr></thead>
    <tbody>{rows.map(r => <tr key={r.d} data-testid="plan-day" data-day={r.d} style={{ borderTop: '1px solid ' + T.line }}><th scope="row" style={{ ...cell, textAlign: 'left', fontWeight: 600 }}>{dayShort(r.d)}</th>
      <td data-testid="plan-hours-needed" data-value={r.needed ?? 'unknown'} style={cell}>{r.needed ?? 'unknown'}</td><td data-testid="plan-hours-rostered" data-value={r.hours} style={{ ...cell, fontWeight: 700, color: r.needed !== null && r.hours < r.needed ? T.amber : T.text }}>{+r.hours.toFixed(1)}{r.needed !== null && r.hours < r.needed ? ` (${+(r.needed - r.hours).toFixed(1)} under)` : ''}</td>
      {data.pay && <><td data-testid="plan-wage-target" data-value={r.target === null ? 'unknown' : r.target / 100} style={cell}>{r.target === null ? 'unknown' : usd(r.target)}</td><td data-testid="plan-cost-rostered" data-value={r.cost === null ? 'unknown' : r.cost / 100} style={{ ...cell, fontWeight: 700, color: r.target !== null && r.cost !== null && r.cost > r.target ? T.amber : T.text }}>{r.cost === null ? 'unknown' : usd(r.cost)}{r.target !== null && r.cost !== null && r.cost > r.target ? ` (${usd(r.cost - r.target)} over)` : ''}</td></>}</tr>)}</tbody></table>
}

/** People on against people needed, hour by hour. The shop as a whole for the week; press a day for each area. What an area needs is not kept anywhere, so it is not made up. */
export function ShapeTab({ days, shifts, data, areas, on }: { days: string[]; shifts: ShiftEntry[]; data: DayLineData; areas: Array<{ id: string; name: string }>; on: boolean }) {
  const [pick, setPick] = useState(days.includes(data.today) ? data.today : days[0]), day = days.includes(pick) ? pick : days[0], r = useMemo(() => hoursShown(days, shifts, data.needs), [days, shifts, data.needs]), hours = Array.from({ length: r.to - r.from }, (_, i) => r.from + i)
  const by = useMemo(() => (on ? areas.map(a => ({ a, s: inOneArea(shifts, a.id) })) : []), [areas, shifts, on]), all = useMemo(() => (on ? days.map(d => ({ d, c: hourCells(d, r.from, r.to, shifts, data.needs.find(n => n.date === d)) })) : []), [on, days, shifts, data.needs, r])
  if (!on) return null
  const box: React.CSSProperties = { display: 'inline-block', width: 34, padding: '3px 0', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }, name: React.CSSProperties = { display: 'inline-block', width: 168, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'bottom' }
  return <div style={{ fontSize: 13, color: T.text, whiteSpace: 'nowrap', overflowX: 'auto' }}>
    <p style={{ margin: '0 0 6px', color: T.muted, whiteSpace: 'normal' }}>People on each hour. Amber is short: people on, then people needed. Press a day to see each area. {data.needs.some(n => n.areas?.length) ? 'An area with no rule of its own is not compared: what it needs is unknown.' : 'What one area needs is not recorded, so only the whole shop is compared.'}</p>
    <div aria-hidden style={{ color: T.muted }}><span style={name} />{hours.map(h => <span key={h} style={box}>{clock(h * 60).replace(/ ([ap])m/, '$1').replace('noon', '12p').replace('midnight', '12a')}</span>)}</div>
    {all.map(({ d, c }) => <Fragment key={d}>
      <div style={{ borderTop: '1px solid ' + T.line }}><button type="button" className="m-tap-ok" aria-expanded={d === day} onClick={() => setPick(d)} style={{ ...name, background: 'none', border: 'none', color: 'inherit', font: 'inherit', fontWeight: 700, textAlign: 'left', cursor: 'pointer', padding: '3px 0', minHeight: 0 }}>{d === day ? '▾' : '▸'} {dayShort(d)}</button>
        {c.map(x => <span key={x.hour} data-testid="roster-shape-hour" data-day={d} data-hour={x.hour} data-area="all" data-needed={x.need ?? 'unknown'} data-rostered={x.on} title={`${dayShort(d)}, ${clock(x.hour * 60)}: ${x.on} on, ${x.need === null ? 'needed is not known' : `${x.need} needed`}`} style={{ ...box, fontWeight: 600, ...(x.short ? { background: 'var(--team-warn, #A3420F)', color: 'var(--team-on-accent, #fff)' } : x.on ? { background: 'var(--team-accent-soft, rgba(127,184,151,.18))' } : { color: T.muted }) }}>{x.on}{x.short ? `/${x.need}` : ''}</span>)}</div>
      <div hidden={d !== day}>{by.map(({ a, s }) => <div key={a.id}><span style={{ ...name, paddingLeft: 14, boxSizing: 'border-box', color: T.muted }}>{a.name}</span>{hours.map(h => { const n = onIn(d, h, s), need = areaNeed(data.needs.find(x => x.date === d), a.id, h), low = need !== null && n < need; return <span key={h} data-testid="roster-shape-hour" data-day={d} data-hour={h} data-area={a.id} data-needed={need ?? 'unknown'} data-rostered={n} title={`${a.name}, ${clock(h * 60)}: ${n} on, ${need === null ? 'needed is not known' : `${need} needed`}`} style={{ ...box, ...(low ? { background: 'var(--team-warn, #A3420F)', fontWeight: 600 } : {}), color: low ? 'var(--team-on-accent, #fff)' : n ? T.text : 'var(--team-quiet, rgba(232,237,231,.45))' }}>{low ? `${n}/${need}` : n}</span> })}</div>)}</div>
    </Fragment>)}
  </div>
}
