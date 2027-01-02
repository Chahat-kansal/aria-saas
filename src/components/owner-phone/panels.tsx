'use client'
/** ARIA-PHONE-2 — a waiting decision you can act on without opening it. */
import { useEffect, useRef, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { buzz, Speed, spring, project, rubber, type Spring } from '@/lib/owner-phone/motion'

/** Push it left: what you can do with it slides out from behind. Nothing happens until one of those is tapped. */
export function SwipeRow({ children, foot, actions, onOpen, busy, note, stack }: { children: ReactNode; /** Buttons that are always in sight, under the row. */ foot?: ReactNode; /** The same thing was asked more than once: drawn as a pile. */ stack?: boolean; actions: { label: string; kind?: 'go' | 'no'; run: () => void }[]; onOpen: () => void; busy: boolean; note?: string }) {
  const top = useRef<HTMLDivElement>(null), g = useRef({ x: 0, from: 0, y: 0, base: 0, on: false, moved: false, s: null as Spring | null, v: new Speed() })
  const W = actions.length * 84
  const set = (x: number) => { g.current.x = x; if (top.current) top.current.style.transform = 'translate3d(' + x + 'px,0,0)' }
  const go = (to: number, v = 0) => { g.current.s?.stop(); g.current.s = spring({ from: g.current.x, to, v, eps: 0.5, response: 0.32, damping: 0.9, on: set }) }
  useEffect(() => () => { g.current.s?.stop() }, [])
  const end = (e: React.PointerEvent) => { const c = g.current; if (!c.on) return; c.on = false; if (!c.moved) return; const v = e.type === 'pointercancel' ? 0 : c.v.at(e.timeStamp), open = project(c.x, v) < -W / 2; if (open && c.base === 0) buzz(); go(open ? -W : 0, v) }
  return (
    <div className={foot ? 'ap-sw card' : 'ap-sw'} data-busy={busy || undefined} data-stack={stack || undefined}><div className="ap-swin">
      <div className="ap-acts" style={{ width: W }}>{actions.map(a => <button type="button" key={a.label} data-kind={a.kind} disabled={busy} onFocus={() => go(-W)} onClick={() => { go(0); a.run() }}>{a.label}</button>)}</div>
      <div ref={top} className="ap-top"
        onClickCapture={e => { const c = g.current; if (c.moved) { c.moved = false; e.stopPropagation() } else if (c.x < -4) { e.stopPropagation(); go(0) } }}
        onPointerDown={e => { const c = g.current; const r = c.s?.stop(); if (r) c.x = r.x; Object.assign(c, { from: e.clientX, y: e.clientY, base: c.x, on: true, moved: false, s: null }); c.v = new Speed(); c.v.add(e.clientX, e.timeStamp) }}
        onPointerMove={e => { const c = g.current; if (!c.on) return; const dx = e.clientX - c.from; if (!c.moved) { if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(e.clientY - c.y)) return; c.moved = true; top.current?.setPointerCapture(e.pointerId) } c.v.add(e.clientX, e.timeStamp); const x = c.base + dx; set(x > 0 ? rubber(x, 120) : x < -W ? -W - rubber(-W - x, 160) : x) }}
        onPointerUp={end} onPointerCancel={end}><button type="button" className="ap-r" disabled={busy} onClick={onOpen}>{children}</button>{foot}</div></div>
      {note && <p role="status">{note}</p>}
    </div>
  )
}

export const Chev = () => <ChevronRight size={18} aria-hidden="true" />
