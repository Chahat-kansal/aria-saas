'use client'
/** ARIA-PHONE-8 — Aria at work, over everything else on the phone: she jumps to what she is about to press, presses it, and goes back to her bar. */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import '@/components/aria-live/aria-live.css'
import AriaFace from '@/components/aria-live/AriaFace'
import type { Aria } from '@/lib/aria-live/character'
import type { Spot } from '@/lib/owner-phone/surface'

export type Mood = 'rest' | 'hear' | 'think' | 'talk' | 'work' | 'ask' | 'glad' | 'sorry'
export interface Puppet { to(at: Spot): Promise<void>; hit(): void; home(): Promise<void>; say(t: string, ms?: number): void; mood(m: Mood): void }
const nap = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
export const AriaPuppet = forwardRef<Puppet, { bar: () => HTMLElement | null; poke: () => void }>(function AriaPuppet({ bar, poke }, ref) {
  const stage = useRef<HTMLDivElement>(null), mark = useRef<HTMLDivElement>(null), face = useRef<HTMLButtonElement>(null), bub = useRef<HTMLDivElement>(null), her = useRef<Aria | null>(null), act = useRef(poke), [flat, setFlat] = useState(false)
  act.current = poke
  const last = useRef<Spot | null>(null), timer = useRef(0)
  useEffect(() => {
    let off = false
    void import('@/lib/aria-live/character').then(c => {
      if (off || !stage.current) return
      if (!c.can3D() || !bar()) { setFlat(true); return }
      her.current = c.createAria({ stage: stage.current, calm: true, stay: true, window: { w: 200, h: 220 }, size: () => (window.innerHeight < 700 ? 24 : 28), home: () => bar()!, ledges: () => [bar(), mark.current].filter((e): e is HTMLDivElement => !!e), usable: () => true, start: { x: stage.current.clientWidth * 0.2, y: -80 }, onPoke: () => { act.current(); return true }, onLost: () => { her.current?.destroy(); her.current = null; if (!off) setFlat(true) } })
    }, () => { if (!off) setFlat(true) })
    return () => { off = true; her.current?.destroy(); her.current = null; window.clearTimeout(timer.current) }
  }, [bar])
  /** Without 3D she is her picture, and goes to the same places. */
  const slide = (x: number, y: number) => { const f = face.current; if (f) f.style.transform = 'translate3d(' + (x - 34) + 'px,' + (y - 66) + 'px,0)' }
  const rest = () => { const r = bar()?.getBoundingClientRect(); if (r) slide(r.left + r.width * 0.16, r.top + 4) }
  useEffect(() => { if (flat) rest() }) // eslint-disable-line react-hooks/exhaustive-deps -- where the bar is changes with what is in it
  useImperativeHandle(ref, () => ({
    to: async at => {
      last.current = at; const m = mark.current!, a = her.current
      Object.assign(m.style, { left: at.l + 'px', top: at.t + 'px', width: Math.max(20, at.w) + 'px', height: Math.max(20, at.h) + 'px' }); m.dataset.on = ''
      if (a) await new Promise<void>(done => { const t = window.setTimeout(done, 1500); a.cancel(); a.act(async () => { a.pose({}, 'keen'); await a.jump(m, at.w > 150 ? 0.72 : 0.5, { mid: Math.min(0.62, 26 / Math.max(26, at.h)) }); window.clearTimeout(t); done(); await a.wait(1e6) }) })
      else { slide(at.l + at.w / 2, at.t + Math.min(at.h * 0.6, 26)); await nap(420) }
    },
    hit: () => { const m = mark.current!; m.animate([{ boxShadow: '0 0 0 0 var(--acc)', opacity: 1 }, { boxShadow: '0 0 0 14px transparent', opacity: 0 }], { duration: 480, easing: 'ease-out' }); delete m.dataset.on; const a = her.current; if (a) { a.PV.sq = -9; a.burst('puff', a.A.x, a.A.y, 5) } try { navigator.vibrate?.(8) } catch { /* no */ } },
    home: async () => { delete mark.current!.dataset.on; last.current = null; const a = her.current, b = bar(); if (!a || !b) { rest(); return } await new Promise<void>(done => { const t = window.setTimeout(done, 1500); a.cancel(); a.act(async () => { await a.jump(b, 0.16); a.pose({}, 'open'); window.clearTimeout(t); done() }) }) },
    say: (t, ms) => { const a = her.current, long = ms ?? 1800 + t.length * 50; if (a) { a.say(t, long); return } const b = bub.current; if (!b) return; b.textContent = t; b.dataset.on = ''; window.clearTimeout(timer.current); timer.current = window.setTimeout(() => { delete b.dataset.on }, long) },
    mood: m => { const a = her.current; if (!a) return; if (m === 'talk') a.pose({ mouth: 1, aR: 1.4 }, 'open'); else if (m === 'hear') a.pose({ aR: 2.2, lean: 0.12 }, 'wow'); else if (m === 'think') a.pose({ lean: -0.12 }, 'keen'); else if (m === 'ask') a.pose({ aL: 1.5, aR: 1.5, mouth: 0.5 }, 'wow'); else if (m === 'glad') a.pose({ aL: 2.5, aR: 2.5, mouth: 1 }, 'happy'); else if (m === 'sorry') a.pose({}, 'sad'); else a.pose({}, 'open') },
  }), [bar]) // eslint-disable-line react-hooks/exhaustive-deps -- everything else is a ref
  return <>
    <div ref={mark} className="as-mark" aria-hidden="true" />
    <div ref={stage} className="ap-aria as-stage" />
    {flat && <><button ref={face} type="button" className="as-face" aria-label="Aria" onClick={() => act.current()}><AriaFace size={68} /></button><div ref={bub} className="as-bub" role="status" /></>}
  </>
})
