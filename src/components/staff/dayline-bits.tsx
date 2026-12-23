'use client'
/** TEAM-2 — small shared pieces of Day line: money and hours in words, the hour marks, and one shift's bar. */
import type { CSSProperties, PointerEvent as RPointer } from 'react'
import { clock, minuteOf, timesOf } from '@/lib/staff/dayline'
import type { ShiftEntry } from '@/lib/staff/roster'

export const L = { bg: 'var(--bg-surface, #13201a)', up: 'var(--bg-elevated, #1b2a23)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(127,127,127,.22))', amber: '#D9822B', bar: '#2D5240' }
export const usd = (c: number) => '$' + (Math.abs(c) / 100).toFixed(2)
export const costWords = (was: number | null, now: number | null) => (now === null ? 'cost unknown, no pay rate on file' : was === null ? `costs ${usd(now)}` : now === was ? 'same cost' : `${usd(now - was)} ${now > was ? 'more' : 'less'}`)
export const plain: CSSProperties = { background: 'none', border: 'none', padding: 0, margin: 0, font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer' }
export const hatch = 'repeating-linear-gradient(45deg, rgba(127,127,127,.26) 0 5px, transparent 5px 11px)'

/** Where a stretch of a day sits on a track, as percentages of the hours drawn. */
export function place(from: number, to: number, r: { from: number; to: number }) {
  const span = (r.to - r.from) * 60, a = Math.max(0, from - r.from * 60), b = Math.min(span, to - r.from * 60)
  return { left: `${(a / span) * 100}%`, width: `${(Math.max(0, b - a) / span) * 100}%` }
}
/** 9a is unreadable; every second or third hour is written out instead. */
export function HourMarks({ r, every }: { r: { from: number; to: number }; every: number }) {
  const hs = Array.from({ length: r.to - r.from }, (_, i) => r.from + i).filter(h => (h - r.from) % every === 0)
  return <div aria-hidden style={{ position: 'relative', height: 22, fontSize: 14, color: L.muted }}>{hs.map(h => <span key={h} style={{ position: 'absolute', left: place(h * 60, h * 60, r).left, paddingLeft: 3, borderLeft: '1px solid ' + L.line, whiteSpace: 'nowrap', lineHeight: '22px' }}>{clock(h * 60)}</span>)}</div>
}
/** Hour lines behind a row. */
export const lines = (r: { from: number; to: number }): CSSProperties => ({ backgroundImage: `linear-gradient(to right, ${L.line} 1px, transparent 1px)`, backgroundSize: `${100 / (r.to - r.from)}% 100%` })

export function Bar({ s, day, r, bad, words, ghost, held, onTap, onDown, onGrip }: {
  s: ShiftEntry; day: string; r: { from: number; to: number }; bad: boolean; words: boolean; ghost?: boolean; held?: boolean
  onTap?: () => void; onDown?: (e: RPointer<HTMLElement>) => void; onGrip?: (e: RPointer<HTMLElement>) => void
}) {
  const a = minuteOf(day, s.start_time), b = minuteOf(day, s.end_time), long = b - a, brk = Number(s.break_minutes) || 0
  const timed = brk > 0 && s.break_at ? minuteOf(day, `${day}T${s.break_at}`) + (minuteOf(day, `${day}T${s.break_at}`) < a ? 1440 : 0) : null, ba = brk > 0 ? timed ?? a + (long - brk) / 2 : null
  const label = `${s.staff_name}, ${timesOf(s)}${brk ? `, ${brk} minute break${timed === null ? ', no time set' : ` at ${clock(timed)}`}` : ''}${bad ? ', needs a look' : ''}`
  return (
    <button type="button" data-shift={s.id} aria-label={label} title={label} onClick={e => { e.stopPropagation(); onTap?.() }} onPointerDown={onDown} onContextMenu={e => e.preventDefault()}
      style={{ ...plain, position: 'absolute', top: 4, bottom: 4, ...place(a, b, r), minWidth: 14, background: L.bar, color: '#fff', borderRadius: 9, overflow: 'hidden', fontSize: 14, fontWeight: 600, border: bad ? '2px solid ' + L.amber : `1px solid rgba(255,255,255,.28)`, borderLeft: bad ? undefined : `5px solid ${s.staff_color || '#7FB897'}`, opacity: ghost ? .4 : 1, boxShadow: held ? '0 6px 18px rgba(0,0,0,.45)' : undefined, zIndex: held ? 6 : 2, cursor: onDown ? 'grab' : 'pointer', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' } as CSSProperties}>
      {ba !== null && <span aria-hidden style={{ position: 'absolute', top: 0, bottom: 0, left: `${((ba - a) / long) * 100}%`, width: `${(brk / long) * 100}%`, minWidth: 5, background: timed === null ? 'repeating-linear-gradient(0deg, rgba(255,255,255,.75) 0 3px, transparent 3px 7px)' : L.bg, ...(timed === null ? { width: 3, minWidth: 3 } : {}) }} />}
      {words && <span style={{ position: 'absolute', left: 6, top: 0, bottom: 0, display: 'flex', alignItems: 'center', whiteSpace: 'nowrap', textShadow: '0 0 4px #1c3328, 0 0 4px #1c3328', pointerEvents: 'none' }}>{timesOf(s)}</span>}
      {onGrip && <span aria-hidden data-grip onPointerDown={onGrip} style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 16, cursor: 'ew-resize', borderRight: '4px double rgba(255,255,255,.7)' }} />}
    </button>
  )
}
