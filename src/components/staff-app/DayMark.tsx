'use client'
/**
 * TEAM-8 — one day of mine as a mark: work is a solid block with its times, leave a rounded pill, asked-for leave the same pill with a broken line,
 * can't work a square of hatching, off nothing but the word. The five are told apart by shape and word on a grey screen too. The paper, hatch and
 * leave colours are the manager's roster's own (schedule-look.ts).
 */
import type { CSSProperties } from 'react'
import type { MyDay } from '@/lib/staff/my-days'
import type { OwnShift } from '@/lib/staff/portal'
import { hatchOf, LOOKS } from '@/lib/staff/schedule-look'
import { dayWords, hm } from './ui'

const K = LOOKS.board
const box: CSSProperties = { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', height: 42, boxSizing: 'border-box', fontSize: 14, lineHeight: 1.2, fontWeight: 600, fontVariantNumeric: 'tabular-nums', letterSpacing: -.2 }
const SHAPE: Record<MyDay['kind'], CSSProperties> = {
  work: { background: K.shift, color: '#fff', borderRadius: 6 }, leave: { background: K.leave, color: K.leaveInk, borderRadius: 21, border: `2px solid ${K.leaveInk}` }, asked: { background: K.paper, color: K.leaveInk, borderRadius: 21, border: `2px dashed ${K.leaveInk}` },
  cant: { background: hatchOf(K), color: K.text, border: `1px solid ${K.rim}` }, off: { color: K.muted, fontWeight: 500 }, not_out: { color: K.muted, fontWeight: 500 },
}
export function DayMark({ d, shifts, head, today, dim, onOpen }: { d: MyDay; shifts: OwnShift[]; /** Write the day's name over it: the strip does, the month has it once at the top. */ head: boolean; today: string; /** Belongs to the month before or after. */ dim?: boolean; onOpen: (date: string) => void }) {
  const on = shifts.filter(s => d.shift_ids.includes(s.shift_id)), one = on.find(s => !s.marked_off) ?? on[0], now = d.date === today
  const said = d.kind === 'work' && one ? `work ${on.map(s => `${hm(s.start_time)} to ${hm(s.end_time)}`).join(' and ')}` : { work: 'work', leave: 'leave', asked: 'leave asked for', cant: 'can’t work', off: 'off', not_out: 'roster not out yet' }[d.kind]
  return (
    <button type="button" data-testid="my-day" data-day={d.date} data-kind={d.kind} aria-label={`${dayWords(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}${now ? ', today' : ''}: ${said}`} onClick={() => onOpen(d.date)}
      style={{ display: 'block', minWidth: 0, width: '100%', padding: '4px 1px 5px', border: now ? `2px solid ${K.accent}` : '2px solid transparent', borderRadius: 10, background: 'none', color: K.text, font: 'inherit', cursor: 'pointer' }}>
      <span style={{ display: 'block', textAlign: 'center', fontSize: 14, lineHeight: 1.25, marginBottom: 3, fontWeight: now ? 700 : 500, color: dim ? K.muted : K.text }}>{head && <>{dayWords(d.date, { weekday: 'short' })}<br /></>}{Number(d.date.slice(8, 10))}</span>
      <span style={{ ...box, ...SHAPE[d.kind] }}>{d.kind === 'work' && one ? <><span>{hm(one.start_time)}</span><span>{on.length > 1 ? `+${on.length - 1} more` : hm(one.end_time)}</span></> : d.word}</span>
    </button>
  )
}
