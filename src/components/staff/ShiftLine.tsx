'use client'
/**
 * TEAM-6 — a shift you work with your hands. The hours of the day run across; the shift is one bar on them, made of its parts. Drag an end, the
 * whole bar, a break, or either edge of a break. Behind it is that person's day (what they can't work, leave, other shifts) and how many people the
 * shop needs against how many are on. It only draws and reports: the geometry is lib/staff/shift-line.ts, and the panel decides what is kept.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { between, clock, STEP, type HourCell } from '@/lib/staff/dayline'
import { addPart, dragAll, dragBreak, dragEdge, edgesOf, endOf, splitAt, stretch, type Hours, type Line } from '@/lib/staff/shift-line'
import { hatch, L, plain } from './dayline-bits'
import { tint } from '@/lib/staff/schedule-look'

export interface Ground { cant: Array<{ from: number; to: number }>; away: Array<{ from: number; to: number; word: string; asked: boolean }>; others: Array<{ from: number; to: number }> }
const PAD = 14, UP = 44, BAR = 64, DOWN = 44, HANDLE = 'var(--team-on-accent, rgba(255,255,255,.95))'
type Grip = { k: 'edge'; i: number } | { k: 'all' } | { k: 'break'; i: number }
export default function ShiftLine({ line, hours, ground, cells, picked, held, onPick, onHours, onLive, onDone }: {
  line: Line; hours: Hours; ground: Ground; cells: HourCell[]; /** The part last tapped, and where. */ picked: { i: number; at: number } | null; /** Locked or absent: it is shown and not moved. */ held?: boolean
  onPick: (p: { i: number; at: number } | null) => void; onHours: (h: Hours) => void; /** While it moves. */ onLive: (l: Line) => void; /** Let go. */ onDone: (l: Line) => void
}) {
  const track = useRef<HTMLDivElement>(null), now = useRef({ line, hours }), [drag, setDrag] = useState<Grip | null>(null), stop = useRef<(() => void) | null>(null)
  now.current = { line, hours }
  useEffect(() => () => stop.current?.(), [])
  const span = (hours.to - hours.from) * 60, pc = (m: number) => `${((m - hours.from * 60) / span) * 100}%`, wide = (a: number, b: number) => `${((b - a) / span) * 100}%`, e = edgesOf(line), end = endOf(line), n = line.parts.length

  const buzz = (a: Line, b: Line, g: Grip) => { const x = (l: Line) => (g.k === 'edge' ? edgesOf(l)[g.i] : g.k === 'all' ? l.start : edgesOf(l)[g.i]); if (x(a) !== x(b) && x(b) % 60 === 0) try { navigator.vibrate?.(8) } catch { /* no buzz on this phone */ } }
  const press = (g: Grip) => (ev: PointerEvent<HTMLElement>) => {
    if (ev.button !== 0) return
    ev.stopPropagation()
    const id = ev.pointerId, x0 = ev.clientX, el = ev.currentTarget, was = now.current.line, moves = !held
    let x = x0, live = false, last = was, tick = 0
    const minute = (px: number) => { const t = track.current!.getBoundingClientRect(), h = now.current.hours; return h.from * 60 + ((px - t.left) / t.width) * (h.to - h.from) * 60 }
    const m0 = minute(x0), base = g.k === 'all' ? was.start : edgesOf(was)[g.i], off = m0 - base
    const read = () => { const to = minute(x) - off, next = g.k === 'all' ? dragAll(was, to) : g.k === 'break' ? dragBreak(was, g.i, to) : dragEdge(was, g.i, to); if (JSON.stringify(next) === JSON.stringify(last)) return; buzz(last, next, g); last = next; now.current.line = next; onLive(next) }
    // Held against an end of the line, the day stretches an hour at a time, under the finger.
    const reach = () => { const t = track.current?.getBoundingClientRect(); if (!t || !live) return; const side = x > t.right + 6 ? 1 : x < t.left - 6 ? -1 : 0; if (!side) return; const h = stretch(now.current.hours, side); if (h.from === now.current.hours.from && h.to === now.current.hours.to) return; now.current.hours = h; onHours(h); requestAnimationFrame(read) }
    const mv = (m: globalThis.PointerEvent) => { if (m.pointerId !== id) return; x = m.clientX; if (!live) { if (!moves || Math.abs(x - x0) < 4) return; live = true; setDrag(g); onPick(null); tick = window.setInterval(reach, 160) } read() }
    const off_ = () => { window.clearInterval(tick); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', no); window.removeEventListener('keydown', esc, true); stop.current = null; setDrag(null) }
    const up = (m: globalThis.PointerEvent) => { if (m.pointerId !== id) return; const moved = live; off_(); if (moved) onDone(last); else if (g.k !== 'edge') { const at = m0, i = g.k === 'break' ? g.i : edgesOf(was).findIndex((s, j) => j < was.parts.length && at >= s && at < s + was.parts[j].min); onPick({ i: i < 0 ? 0 : i, at }) } }
    const no = () => { off_(); onLive(was) }, esc = (k: globalThis.KeyboardEvent) => { if (k.key === 'Escape' && live) { k.stopPropagation(); no() } }
    try { el.setPointerCapture(id) } catch { /* the window listeners are enough */ }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', no); window.addEventListener('keydown', esc, true); stop.current = off_
  }
  /** Arrows move what has the focus by 15 minutes; with Shift, the other end (or, on the whole bar, the finish). */
  const keys = (g: Grip) => (ev: KeyboardEvent) => {
    const by = ev.key === 'ArrowRight' || ev.key === 'ArrowUp' ? STEP : ev.key === 'ArrowLeft' || ev.key === 'ArrowDown' ? -STEP : 0
    if (!by || held) return
    ev.preventDefault(); ev.stopPropagation()
    const l = ev.shiftKey ? dragEdge(line, g.k === 'edge' && g.i === n ? 0 : n, (g.k === 'edge' && g.i === n ? line.start : end) + by) : g.k === 'all' ? dragAll(line, line.start + by) : g.k === 'break' ? dragBreak(line, g.i, e[g.i] + by) : dragEdge(line, g.i, e[g.i] + by)
    onDone(l)
  }
  const slider = (label: string, value: number, text: string, min: number, max: number) => ({ role: 'slider', tabIndex: held ? -1 : 0, 'aria-label': label, 'aria-valuemin': min, 'aria-valuemax': max, 'aria-valuenow': value, 'aria-valuetext': text, 'aria-disabled': held || undefined }) as const
  const top = Math.max(1, ...cells.map(c => Math.max(c.on, c.need ?? 0))), hs = cells.filter(c => c.hour >= hours.from && c.hour < hours.to), step = (k: 'on' | 'need') => hs.map((c, i) => { const y = 1 - (c[k] ?? 0) / (top * 1.08), x = c.hour - hours.from; return `${i ? 'L' : 'M'}${x} ${y}L${x + 1} ${y}` }).join('')
  const every = hours.to - hours.from > 20 ? 4 : hours.to - hours.from > 13 ? 3 : 2, known = hs.some(c => c.need !== null)
  const bubble = drag ? (drag.k === 'edge' ? { at: e[drag.i], t: clock(e[drag.i]) } : drag.k === 'all' ? { at: (line.start + end) / 2, t: between(line.start, end) } : { at: e[drag.i] + line.parts[drag.i].min / 2, t: between(e[drag.i], e[drag.i + 1]) }) : null
  const round = { ...plain, position: 'absolute', width: 44, height: 44, display: 'grid', placeItems: 'center' } as const, dot = <span aria-hidden style={{ width: 28, height: 28, borderRadius: 99, background: 'var(--team-accent, #2D5240)', border: '1.5px solid var(--team-accent, #7FB897)', color: 'var(--team-on-accent, #fff)', display: 'grid', placeItems: 'center', fontSize: 19, lineHeight: 1, fontWeight: 600 }}>+</span>
  const sel = picked && line.parts[picked.i] ? picked : null, plus = sel && !drag && !held && line.parts[sel.i].kind === 'work' && splitAt(line, sel.at)
  return (
    <div data-shift-line style={{ position: 'relative', height: UP + BAR + DOWN + 20, padding: `0 ${PAD}px`, userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' } as React.CSSProperties}>
      <div ref={track} data-track style={{ position: 'relative', height: '100%' }}>
        {/* The day behind it */}
        <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, top: UP - 6, height: BAR + 12, background: 'var(--team-accent-soft, rgba(127,184,151,.26))', borderRadius: 6, overflow: 'hidden' }}>
          {Array.from({ length: hours.to - hours.from + 1 }, (_, i) => hours.from + i).map(h => <span key={h} style={{ position: 'absolute', top: 0, bottom: 0, left: pc(h * 60), borderLeft: `${h === 24 ? 2 : 1}px solid ${h === 24 ? L.muted : L.line}` }} />)}
          {hs.length > 0 && <svg viewBox={`0 0 ${hours.to - hours.from} 1`} preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
            <path d={`${step('on')}L${hs[hs.length - 1].hour + 1 - hours.from} 1L${hs[0].hour - hours.from} 1Z`} fill="var(--team-accent-soft, rgba(127,184,151,.16))" />{known && <path d={step('need')} fill="none" stroke="var(--team-warn, #D9A45B)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" opacity=".8" />}
          </svg>}
          {ground.cant.map((c, i) => <span key={'c' + i} style={{ position: 'absolute', top: 0, bottom: 0, left: pc(c.from), width: wide(c.from, c.to), background: 'repeating-linear-gradient(45deg, var(--team-up, #0b120e) 0 5px, var(--team-line, #3a453e) 5px 8px)' }} />)}
          {ground.away.map((a, i) => <span key={'a' + i} style={{ position: 'absolute', top: 0, bottom: 0, left: pc(a.from), width: wide(a.from, a.to), background: a.asked ? 'transparent' : 'var(--team-warn-soft, rgba(217,130,43,.24))', border: `1.5px ${a.asked ? 'dashed' : 'solid'} ${L.amber}`, boxSizing: 'border-box' }} />)}
          {ground.others.map((o, i) => <span key={'o' + i} style={{ position: 'absolute', top: 14, bottom: 14, left: pc(o.from), width: wide(o.from, o.to), background: L.up, border: '1.5px dashed ' + L.muted, borderRadius: 6, boxSizing: 'border-box' }} />)}
        </div>
        {/* The shift */}
        <div data-bar {...slider('The whole shift', line.start, between(line.start, end), 0, 1425)} onKeyDown={keys({ k: 'all' })} onPointerDown={press({ k: 'all' })}
          style={{ position: 'absolute', top: UP, height: BAR, left: pc(line.start), width: wide(line.start, end), borderRadius: 10, background: 'var(--team-accent, #3B6B54)', boxShadow: drag ? '0 8px 22px var(--team-shade, rgba(0,0,0,.45))' : '0 2px 6px var(--team-shade, rgba(0,0,0,.3))', outlineOffset: 3, cursor: held ? 'default' : drag?.k === 'all' ? 'grabbing' : 'grab', touchAction: 'none', overflow: 'hidden', border: '1.5px solid var(--team-accent, #9AD0B2)', boxSizing: 'border-box' }}>
          {line.parts.map((p, i) => { const a = ((e[i] - line.start) / (end - line.start)) * 100, w = (p.min / (end - line.start)) * 100; return p.kind === 'break' ? <span key={i} aria-hidden style={{ position: 'absolute', top: 0, bottom: 0, left: `${a}%`, width: `${w}%`, background: L.bg, borderLeft: '1.5px solid var(--team-accent, #9AD0B2)', borderRight: '1.5px solid var(--team-accent, #9AD0B2)', opacity: .96 }}><i style={{ position: 'absolute', left: 0, right: 0, top: '50%', borderTop: '2px dotted var(--team-accent, #9AD0B2)' }} /></span>
            : <span key={i} aria-hidden style={{ position: 'absolute', top: 0, bottom: 0, left: `${a}%`, width: `${w}%`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 600, color: 'var(--team-on-accent, #fff)', overflow: 'hidden', whiteSpace: 'nowrap', background: sel?.i === i ? tint('var(--team-on-accent, #fff)', 16) : undefined, borderLeft: i && line.parts[i - 1].kind === 'work' ? '2px dashed rgba(255,255,255,.75)' : undefined, boxSizing: 'border-box' }}>{p.area_name && (p.min / span) * 356 > p.area_name.length * 8 + 14 ? p.area_name : ''}</span> })}
        </div>
        {/* A break as a whole: a target as wide as a thumb, however short the break. */}
        {!held && line.parts.map((p, i) => p.kind === 'break' && <div key={'k' + i} data-break={i} {...slider('Break', e[i], between(e[i], e[i + 1]), e[i - 1], e[i + 2] ?? end)} onKeyDown={keys({ k: 'break', i })} onPointerDown={press({ k: 'break', i })} style={{ position: 'absolute', top: UP, height: BAR, left: `calc(${pc(e[i] + p.min / 2)} - max(22px, ${(p.min / span) * 50}%))`, width: `max(44px, ${wide(e[i], e[i + 1])})`, cursor: 'grab', touchAction: 'none', borderRadius: 8 }} />)}
        {/* The two ends */}
        {!held && ([[0, 'Start'], [n, 'Finish']] as const).map(([i, t]) => <div key={t} data-end={t} {...slider(t, e[i], clock(e[i]), i ? e[n - 1] + STEP : 0, i ? line.start + 1425 : e[1] - STEP)} onKeyDown={keys({ k: 'edge', i })} onPointerDown={press({ k: 'edge', i })} style={{ position: 'absolute', top: UP - 2, height: BAR + 4, width: 44, left: `calc(${pc(e[i])} - ${i ? 14 : 30}px)`, cursor: 'ew-resize', touchAction: 'none', display: 'flex', alignItems: 'center', justifyContent: i ? 'flex-start' : 'flex-end', padding: '0 8px', boxSizing: 'border-box', borderRadius: 8 }}><span aria-hidden style={{ width: 12, height: 38, borderRadius: 6, background: HANDLE, boxShadow: '0 1px 4px var(--team-shade, rgba(0,0,0,.5))', display: 'grid', placeItems: 'center' }}><i style={{ width: 2, height: 16, background: 'var(--team-accent, #2D5240)', borderRadius: 2 }} /></span></div>)}
        {/* Lines inside the shift hang below it, one each side of a break, so both can be held even when it is short. */}
        {!held && e.slice(1, n).map((m, j) => { const i = j + 1, left = line.parts[i].kind === 'break', right = line.parts[i - 1].kind === 'break', what = left ? 'Break starts' : right ? 'Break ends' : 'Where the shift splits'; return <div key={'e' + i} data-edge={i} {...slider(what, m, clock(m), e[i - 1], e[i + 1])} onKeyDown={keys({ k: 'edge', i })} onPointerDown={press({ k: 'edge', i })} style={{ position: 'absolute', top: UP + BAR, height: DOWN, width: 44, left: `calc(${pc(m)} - ${left ? 42 : right ? 2 : 22}px)`, cursor: 'ew-resize', touchAction: 'none', borderRadius: 8 }}><span aria-hidden style={{ position: 'absolute', top: 0, height: 14, borderLeft: '2px solid var(--team-accent, #9AD0B2)', left: left ? 41 : right ? 1 : 21 }} /><span aria-hidden style={{ position: 'absolute', top: 12, width: 18, height: 18, borderRadius: left ? '9px 2px 9px 9px' : right ? '2px 9px 9px 9px' : 9, background: 'var(--team-accent, #9AD0B2)', boxShadow: '0 1px 4px var(--team-shade, rgba(0,0,0,.5))', left: left ? 24 : right ? 2 : 13 }} /></div> })}
        {/* Above it: another part before or after, and a cut where you tapped. */}
        {!held && !drag && ([['before', line.start], ['after', end]] as const).map(([side, m]) => { const next = addPart(line, side); return next && <button key={side} type="button" aria-label={`Add an hour ${side} as its own part`} title={`Add another part ${side}`} onClick={() => { onDone(next); onPick({ i: side === 'before' ? 0 : next.parts.length - 1, at: side === 'before' ? next.start + 30 : endOf(next) - 30 }) }} style={{ ...round, top: 0, left: `calc(${pc(m)} - ${side === 'before' ? 34 : 10}px)` }}>{dot}</button> })}
        {plus && <button type="button" data-split aria-label={`Split the shift at ${clock(edgesOf(plus)[sel!.i + 1])}`} title="Split it here" onClick={() => { onDone(plus); onPick({ i: sel!.i + 1, at: edgesOf(plus)[sel!.i + 1] + 1 }) }} style={{ ...round, top: 0, left: `calc(clamp(${pc(line.start)} + 34px, ${pc(sel!.at)}, ${pc(end)} - 34px) - 22px)` }}>{dot}</button>}
        {bubble && <span role="presentation" data-bubble style={{ position: 'absolute', top: 4, left: `clamp(30px, ${pc(bubble.at)}, calc(100% - 30px))`, transform: 'translateX(-50%)', background: 'var(--text-primary, #E8EDE7)', color: 'var(--team-card, #16211b)', borderRadius: 9, padding: '5px 10px', fontSize: 15, fontWeight: 700, whiteSpace: 'nowrap', pointerEvents: 'none', boxShadow: '0 4px 12px var(--team-shade, rgba(0,0,0,.4))', fontVariantNumeric: 'tabular-nums' }}>{bubble.t}</span>}
        <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 20, fontSize: 14, color: L.muted }}>{Array.from({ length: hours.to - hours.from + 1 }, (_, i) => hours.from + i).filter(h => h % every === 0).map(h => <span key={h} style={{ position: 'absolute', left: pc(h * 60), transform: 'translateX(-50%)', whiteSpace: 'nowrap' }}>{clock(h * 60).replace('midnight', '12 am')}</span>)}</div>
      </div>
    </div>
  )
}
