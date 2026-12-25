'use client'
/**
 * TEAM-5 — people down the side, days across: four weeks at once, or one week on a phone. Times only, so it fits. In the week that is open a tap
 * opens the shift or adds one; in any other week it opens that week first.
 */
import { Fragment } from 'react'
import { cantWork, dayName, dayShort, paidHours, timesOf } from '@/lib/staff/dayline'
import type { DayLineData } from '@/lib/staff/dayline-load'
import { inArea, peopleWords, type Row, type RowShift } from '@/lib/staff/schedule-rows'
import { hatch, L, LockMark, plain, tight, usd } from './dayline-bits'

export interface WeeksShift extends RowShift { staff_name: string; elsewhere?: boolean; declined_at?: string | null; confirmed_by_staff?: boolean; locked?: boolean }
const NAME = 118, COL = 58, monday = (d: string) => new Date(d + 'T12:00:00Z').getUTCDay() === 1
export default function WeeksView({ days, today, rows, shifts, away, open, unavailable, weeks, inWeek, pay, onShift, onEmpty, onDay, onPerson }: {
  days: string[]; today: string; rows: Row[]; shifts: WeeksShift[]; away: DayLineData['away']; open: Array<{ id: string; start: string; end: string }>; unavailable: DayLineData['check']['unavailable']
  /** Monday to what staff can see. Missing = not said. */ weeks: Record<string, 'published' | 'draft' | 'empty'>; inWeek: (day: string) => boolean; pay: boolean
  onShift: (s: WeeksShift) => void; onEmpty: (staffId: string, day: string, at: { x: number; y: number }, area: string | null) => void; onDay: (day: string) => void; onPerson: (id: string) => void
}) {
  const by = new Map<string, WeeksShift[]>(); for (const s of shifts) { const k = s.staff_member_id + s.start_time.slice(0, 10); by.set(k, [...(by.get(k) ?? []), s].sort((a, b) => a.start_time.localeCompare(b.start_time))) }
  const several = days.length > 7, cell = (d: string) => ({ minWidth: COL, width: COL, padding: 2, borderLeft: monday(d) ? '2px solid ' + L.muted : '1px solid ' + L.line, background: d === today ? 'var(--team-accent-soft, rgba(127,184,151,.10))' : undefined, verticalAlign: 'top' }) as const
  const stick = { position: 'sticky', left: 0, zIndex: 3, background: L.bg, width: NAME, minWidth: NAME, maxWidth: NAME, padding: '6px 8px 6px 0', textAlign: 'left', borderRight: '1px solid ' + L.line, verticalAlign: 'top' } as const
  return <div data-testid="roster-grid" data-view={several ? 'weeks' : 'person'} data-from={days[0]} data-to={days[days.length - 1]} data-weeks tabIndex={0} aria-label={several ? 'Four weeks. Scroll sideways.' : 'The week. Scroll sideways.'} style={{ overflow: 'auto', maxHeight: 'var(--roster-room, 78vh)', color: L.text }}>
    <table data-keep-table style={{ borderCollapse: 'collapse', fontSize: 14 }}>
      <thead style={{ position: 'sticky', top: 0, zIndex: 5, background: L.bg }}><tr><th style={{ ...stick, zIndex: 6 }}>{peopleWords(rows)}</th>{days.map(d => { const w = weeks[d]; return <Fragment key={d}><th style={{ ...cell(d), fontWeight: 500 }}><button type="button" onClick={() => onDay(d)} aria-label={`Open ${dayShort(d)}`} style={{ ...plain, width: '100%', minHeight: 48, textAlign: 'center', fontSize: 14, lineHeight: 1.25, fontWeight: d === today ? 700 : 500 }}>{dayName(d).slice(0, 3)}<br />{Number(d.slice(8, 10))}{several && monday(d) && w ? <span style={{ display: 'block', fontSize: 14, color: w === 'published' ? 'var(--sk-ok, #9AD0B2)' : w === 'draft' ? 'var(--sk-warn, #F2C078)' : L.muted }}>{w === 'published' ? 'Out' : w === 'draft' ? 'Draft' : 'Empty'}</span> : null}</button></th>{several && !monday(d) && new Date(d + 'T12:00:00Z').getUTCDay() === 0 && <th style={{ minWidth: 46, color: L.muted, fontWeight: 500 }}>Hours</th>}</Fragment> })}</tr></thead>
      <tbody>
        {open.length > 0 && <tr style={{ background: 'var(--team-warn-soft, rgba(217,130,43,.14))' }}><th scope="row" style={{ ...stick, fontSize: 14.5 }}>{open.length} open</th>{days.map(d => <Fragment key={d}><td style={cell(d)}>{open.filter(o => o.start.slice(0, 10) === d).slice(0, 2).map(o => <button key={o.id} type="button" onClick={() => onDay(d)} aria-label={`Open shift, ${dayShort(d)}, ${timesOf({ start_time: o.start, end_time: o.end })}`} style={{ ...plain, width: '100%', minHeight: 44, marginBottom: 2, borderRadius: 8, textAlign: 'center', background: 'var(--team-warn, #7A4A12)', color: 'var(--team-on-accent, #fff)', border: '1px dashed var(--team-warn, #F0B36A)' }}>{tight({ start_time: o.start, end_time: o.end }).join('–')}</button>)}{(n => n > 2 && <button type="button" onClick={() => onDay(d)} aria-label={`All ${n} open shifts, ${dayShort(d)}`} style={{ ...plain, width: '100%', minHeight: 44, textAlign: 'center', fontWeight: 700 }}>+{n - 2}</button>)(open.filter(o => o.start.slice(0, 10) === d).length)}</td>{several && new Date(d + 'T12:00:00Z').getUTCDay() === 0 && <td />}</Fragment>)}</tr>}
        {rows.map(x => <Fragment key={x.key}>
          {x.heading && <tr><th colSpan={days.length + 1 + (several ? 4 : 0)} style={{ textAlign: 'left', background: L.up, padding: 0 }}><span style={{ position: 'sticky', left: 0, display: 'inline-block', padding: '6px 8px', fontSize: 15 }}>{x.heading}</span></th></tr>}
          <tr style={{ borderTop: '1px solid ' + L.line }}><th scope="row" style={stick}><button type="button" onClick={() => onPerson(x.p.id)} style={{ ...plain, display: 'block', width: '100%', minHeight: 44 }}><span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 14.5, fontWeight: 700 }}>{x.p.name}</span>{!several && <span style={{ color: L.muted, fontWeight: 400 }}>{x.cells.hours}</span>}</button></th>
            {days.map((d, i) => {
              const mine = (by.get(x.p.id + d) ?? []).filter(s => x.area === null || inArea(s, x.area)), off = away.filter(a => a.staff_id === x.p.id && d >= a.from && d <= a.to).sort((a, b) => Number(a.asked) - Number(b.asked))[0], cant = cantWork(unavailable, x.p.id, d), sunday = new Date(d + 'T12:00:00Z').getUTCDay() === 0
              const wk = sunday ? days.slice(Math.max(0, i - 6), i + 1).reduce((t, q) => t + (by.get(x.p.id + q) ?? []).filter(s => !s.absent).reduce((n, s) => n + paidHours(s), 0), 0) : 0
              return <Fragment key={d}><td style={{ ...cell(d), ...(cant.length ? { backgroundImage: hatch } : {}) }} title={cant.length ? `${x.p.first} can’t work ${cant.some(c => c.from === 0 && c.to === 1440) ? 'this day' : 'some of this day'}` : undefined}>
                {off && <span style={{ display: 'block', fontSize: 14, lineHeight: 1.2, padding: '2px 3px', marginBottom: 2, borderRadius: 6, border: `1px ${off.asked ? 'dashed' : 'solid'} ${L.amber}` }}>{off.asked ? 'Asked' : off.word === 'Away sick' ? 'Sick' : 'Leave'}{off.part ? ` ${tight({ start_time: `${d}T${off.part.from}`, end_time: `${d}T${off.part.to}` }).join('–')}` : ''}</span>}
                {mine.map(s => <button key={s.id} type="button" data-testid="shift-chip" data-shift-id={s.id} data-staff-id={s.staff_member_id} data-day={d} data-start={s.start_time.slice(11, 16)} data-end={s.end_time.slice(11, 16)} data-shift={s.id} onClick={() => onShift(s)} title={pay && s.cost_cents ? usd(s.cost_cents) : undefined} aria-label={`${s.staff_name}, ${dayShort(d)}, ${timesOf(s)}${s.elsewhere ? ', at another site' : ''}${s.absent ? ', absent' : s.declined_at ? ', said they can’t' : s.confirmed_by_staff ? ', confirmed' : ''}`} style={{ ...plain, width: '100%', minHeight: 44, marginBottom: 2, borderRadius: 8, textAlign: 'center', fontWeight: 600, background: s.elsewhere || s.absent ? L.up : L.bar, color: s.elsewhere || s.absent ? L.text : 'var(--team-on-accent, #fff)', border: s.absent ? '1.5px dashed ' + L.amber : s.elsewhere ? '1px dashed ' + L.muted : s.declined_at || (off && !off.part) ? '2px solid ' + L.mark : '1px solid rgba(255,255,255,.28)' }}>{s.locked && <LockMark />}{s.absent ? 'Absent' : tight(s).join('–')}</button>)}
                {!mine.length && !x.p.gone && <button type="button" onClick={e => { const b = e.currentTarget.getBoundingClientRect(); onEmpty(x.p.id, d, { x: b.left + b.width / 2, y: b.top + b.height / 2 }, x.area) }} aria-label={`${inWeek(d) ? 'Add a shift for' : 'Open the week for'} ${x.p.name}, ${dayShort(d)}`} style={{ ...plain, width: '100%', minHeight: off ? 24 : 44 }} />}
              </td>{several && sunday && <td style={{ textAlign: 'center', color: wk > 38 ? 'var(--sk-over, #D9822B)' : L.muted, fontWeight: wk > 38 ? 700 : 400, verticalAlign: 'middle' }}>{wk ? +wk.toFixed(1) : ''}</td>}</Fragment>
            })}</tr>
        </Fragment>)}
      </tbody>
    </table>
    {!rows.length && <p style={{ fontSize: 15 }}>Nobody to show.</p>}
  </div>
}
