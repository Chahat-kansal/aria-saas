'use client'
/** TEAM-6 — tap an empty day and pick: the shifts this shop really uses, one tap each, or draw it. Opens where you tapped and stays on the screen. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { dayShort, timesOf } from '@/lib/staff/dayline'
import type { Usual } from '@/lib/staff/shift-line'
import { L, plain } from './dayline-bits'

export interface Spot { staff: string; first: string; day: string; x: number; y: number }
export const usualWords = (u: Usual) => timesOf({ start_time: `2027-01-04T${u.start}:00`, end_time: `2027-01-0${u.end <= u.start ? 5 : 4}T${u.end}:00` })
export default function QuickAdd({ at, usual, why, onPick, onDraw, onType, onClose }: { at: Spot; /** TEAM-7 — read what was typed ("8-4", a saved shift's name) and put it down. The sentence back is why not; null = done. */ onType: (text: string) => string | null; usual: Usual[]; /** Why this one would not suit them then. */ why: (u: Usual) => string | null; onPick: (u: Usual) => void; onDraw: () => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), [text, setText] = useState(''), [no, setNo] = useState<string | null>(null), [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => { const b = box.current!.getBoundingClientRect(); setPos({ left: Math.max(8, Math.min(window.innerWidth - b.width - 8, at.x - 40)), top: at.y + b.height + 12 > window.innerHeight ? Math.max(8, at.y - b.height - 12) : at.y + 12 }) }, [at])
  useEffect(() => { if (window.matchMedia('(pointer: fine)').matches) box.current?.querySelector('input')?.focus({ preventScroll: true }); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); const all = [...(box.current?.querySelectorAll('button') ?? [])], i = all.indexOf(document.activeElement as HTMLButtonElement), d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (d && all.length) { e.preventDefault(); all[(i + d + all.length) % all.length].focus() } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  const item = { ...plain, display: 'block', width: '100%', boxSizing: 'border-box', minHeight: 40, padding: '6px 14px', borderRadius: 10, fontSize: 15, fontWeight: 600 } as const
  return <><div aria-hidden onPointerDown={onClose} style={{ position: 'fixed', inset: 0, zIndex: 1150 }} />
    <div ref={box} role="menu" aria-label={`Add a shift for ${at.first}, ${dayShort(at.day)}`} style={{ position: 'fixed', left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden', zIndex: 1160, width: 232, background: '#16211b', color: L.text, border: '1px solid #7FB897', borderRadius: 14, padding: 6, boxShadow: '0 14px 40px rgba(0,0,0,.55)' }}>
      <p style={{ margin: 0, padding: '6px 14px 4px', fontSize: 14, color: L.muted }}>{at.first}, {dayShort(at.day)}</p>
      <div style={{ padding: '2px 8px 6px' }}><input data-testid="roster-type-shift" className="m-tap-ok" aria-label="Type a shift" placeholder="Type it: 8-4, 7:30-3" value={text} onChange={e => { setText(e.target.value); setNo(null) }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); setNo(onType(text)) } }} style={{ width: '100%', height: 40, boxSizing: 'border-box', borderRadius: 8, border: '1px solid rgba(232,237,231,.35)', background: '#0f1813', color: '#E8EDE7', padding: '0 10px', fontSize: 16, fontFamily: 'inherit' }} />{no && <p role="alert" style={{ margin: '4px 2px 0', fontSize: 13.5, lineHeight: 1.35, color: '#F2C078' }}>{no}</p>}</div>
      {usual.map(u => { const no = why(u); return <button key={u.start + u.end} type="button" role="menuitem" data-testid="roster-usual-shift" data-start={u.start} data-end={u.end} style={{ ...item, ...(no ? { fontWeight: 500 } : {}) }} onClick={() => onPick(u)}>{usualWords(u)}{no && <span style={{ display: 'block', fontSize: 14, fontWeight: 400, color: '#F2C078', lineHeight: 1.35 }}>{no}</span>}</button> })}
      <button type="button" role="menuitem" style={{ ...item, borderTop: usual.length ? '1px solid ' + L.line : undefined, borderRadius: usual.length ? '0 0 10px 10px' : 10, color: '#9AD0B2' }} onClick={onDraw}>{usual.length ? 'Draw it' : 'Add a shift'}</button>
    </div></>
}
