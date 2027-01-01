'use client'
/** ARIA-PHONE-2 — app switcher, and a waiting decision you can act on without opening it. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { buzz, Speed, spring, project, rubber, type Spring } from '@/lib/owner-phone/motion'
import { paint, switcherBox, type Box, type Win } from '@/lib/owner-phone/windows'
import { PhoneIcon, type Tone } from './icons'

/** Push it left: what you can do with it slides out from behind. Nothing happens until one of those is tapped. */
export function SwipeRow({ children, actions, onOpen, busy, note }: { children: ReactNode; actions: { label: string; kind?: 'go' | 'no'; run: () => void }[]; onOpen: () => void; busy: boolean; note?: string }) {
  const top = useRef<HTMLButtonElement>(null), g = useRef({ x: 0, from: 0, y: 0, base: 0, on: false, moved: false, s: null as Spring | null, v: new Speed() })
  const W = actions.length * 84
  const set = (x: number) => { g.current.x = x; if (top.current) top.current.style.transform = 'translate3d(' + x + 'px,0,0)' }
  const go = (to: number, v = 0) => { g.current.s?.stop(); g.current.s = spring({ from: g.current.x, to, v, eps: 0.5, response: 0.32, damping: 0.9, on: set }) }
  useEffect(() => () => { g.current.s?.stop() }, [])
  const end = (e: React.PointerEvent) => { const c = g.current; if (!c.on) return; c.on = false; if (!c.moved) return; const v = e.type === 'pointercancel' ? 0 : c.v.at(e.timeStamp), open = project(c.x, v) < -W / 2; if (open && c.base === 0) buzz(); go(open ? -W : 0, v) }
  return (
    <div className="ap-sw" data-busy={busy || undefined}>
      <div className="ap-acts" style={{ width: W }}>{actions.map(a => <button type="button" key={a.label} data-kind={a.kind} disabled={busy} onFocus={() => go(-W)} onClick={() => { go(0); a.run() }}>{a.label}</button>)}</div>
      <button ref={top} type="button" className="ap-r" disabled={busy}
        onPointerDown={e => { const c = g.current; const r = c.s?.stop(); if (r) c.x = r.x; Object.assign(c, { from: e.clientX, y: e.clientY, base: c.x, on: true, moved: false, s: null }); c.v = new Speed(); c.v.add(e.clientX, e.timeStamp) }}
        onPointerMove={e => { const c = g.current; if (!c.on) return; const dx = e.clientX - c.from; if (!c.moved) { if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(e.clientY - c.y)) return; c.moved = true; e.currentTarget.setPointerCapture(e.pointerId) } c.v.add(e.clientX, e.timeStamp); const x = c.base + dx; set(x > 0 ? rubber(x, 120) : x < -W ? -W - rubber(-W - x, 160) : x) }}
        onPointerUp={end} onPointerCancel={end} onClick={() => { if (g.current.moved) { g.current.moved = false; return } if (g.current.x < -4) go(0); else onOpen() }}>
        {children}
      </button>
      {note && <p role="status">{note}</p>}
    </div>
  )
}

function Card({ w, run, close, front }: { w: Win; run: (from: Box) => void; close: () => void; front: boolean }) {
  const box = useRef<HTMLButtonElement>(null), g = useRef({ y: 0, x: 0, on: false, up: false, v: new Speed() }), b = switcherBox()
  useLayoutEffect(() => { if (box.current) { const i = box.current.firstElementChild as HTMLElement; paint(w, i) } }, [w])
  const set = (y: number) => { const e = box.current; if (e) { e.style.transform = 'translate3d(0,' + y + 'px,0)'; e.style.opacity = String(Math.max(0.2, 1 + y / (b.h * 1.2))) } }
  const end = (e: React.PointerEvent) => {
    const c = g.current
    if (!c.on) return
    c.on = false
    if (!c.up) return
    const y = e.clientY - c.y, v = e.type === 'pointercancel' ? 0 : c.v.at(e.timeStamp), out = project(y, v) < -b.h * 0.35
    spring({ from: Math.min(0, y), to: out ? -b.h * 1.3 : 0, v, eps: 1, response: 0.34, damping: 0.95, on: set, done: out ? close : undefined })
    if (out) buzz()
  }
  return (
    <div className="ap-open-app" style={{ width: b.w }} data-front={front || undefined}>
      <p><PhoneIcon id={w.id} tone={w.tone as Tone} size={30} /><b>{w.label}</b></p>
      <button ref={box} type="button" aria-label={'Go to ' + w.label} style={{ width: b.w, height: b.h }}
        onPointerDown={e => { Object.assign(g.current, { y: e.clientY, x: e.clientX, on: true, up: false }); g.current.v = new Speed(); g.current.v.add(e.clientY, e.timeStamp) }}
        onPointerMove={e => { const c = g.current; if (!c.on) return; const dy = e.clientY - c.y; if (!c.up) { if (dy > -8 || Math.abs(dy) < Math.abs(e.clientX - c.x)) return; c.up = true; e.currentTarget.setPointerCapture(e.pointerId) } c.v.add(e.clientY, e.timeStamp); set(dy < 0 ? dy : rubber(dy, 80)) }}
        onPointerUp={end} onPointerCancel={end} onClick={e => { if (g.current.up) { g.current.up = false; return } const r = e.currentTarget.getBoundingClientRect(); run({ l: r.left, t: r.top, w: r.width, h: r.height }) }}
        onKeyDown={e => { if (e.key === 'Delete' || e.key === 'Backspace') close() }}>
        <span className="ap-shrink" style={{ transform: 'scale(.68)' }} />
      </button>
    </div>
  )
}
export function Switcher({ list, run, close, clear, leave }: { list: Win[]; run: (w: Win, from: Box) => void; close: (w: Win) => void; clear: () => void; leave: () => void }) {
  const [gone, setGone] = useState(false)
  useEffect(() => { if (!list.length && !gone) { setGone(true) } }, [list.length, gone])
  return <>
    <div className="ap-open-apps" onClick={e => { if (!(e.target as HTMLElement).closest('.ap-open-app')) leave() }}>{list.map((w, i) => <Card key={w.href} w={w} front={i === 0} run={b => run(w, b)} close={() => close(w)} />)}
      {!list.length && <p className="ap-none">No apps are open. Open one and swipe up from the bottom to come back here.</p>}</div>
    <div className="ap-clear">{list.length > 0 && <button type="button" className="ap-gl" onClick={clear}>Close all</button>}<button type="button" className="ap-gl" onClick={leave}>Home screen</button></div>
  </>
}
export const Chev = () => <ChevronRight size={18} aria-hidden="true" />
