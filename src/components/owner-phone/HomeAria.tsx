'use client'
/**
 * ARIA-PHONE-6 — Aria herself on the home screen. She stands on the dock. When something is waiting she goes up to the card it is on, says what it is, and comes back;
 * tapped, she says the next true thing she knows, and tapped again while she is saying it she opens it. She is the character chosen in Settings, and never
 * comes back once she has been sent off there or here.
 *
 * She is fetched once the home screen has been still for a moment, and stops entirely under a panel, in an app and while arranging.
 */
import { useEffect, useRef, type RefObject } from 'react'
import '@/components/aria-live/aria-live.css'
import type { Aria } from '@/lib/aria-live/character'
import type { Line } from '@/lib/owner-phone/space'

export default function HomeAria({ root, resting, lines, open }: { root: RefObject<HTMLElement>; resting: boolean; lines: Line[]; open: (key: string) => void }) {
  const box = useRef<HTMLDivElement>(null), her = useRef<Aria | null>(null), now = useRef({ lines, open, resting }), told = useRef(''), said = useRef<{ key?: string; till: number; n: number }>({ till: 0, n: -1 })
  const quiet = useRef(0)
  // back from under a panel she is there at once, and moves only when the panel is gone
  useEffect(() => { if (now.current.resting && !resting) { quiet.current = performance.now() + 800; her.current?.freeze(true) } now.current = { lines, open, resting }; her.current?.rest(resting) })
  useEffect(() => {
    let off = false, tick = 0, life = 0, thumb = false, free = 0
    // Under a thumb she keeps still, and standing about she moves for a second now and then: what you are doing comes first, and so does the battery
    const down = (e: TouchEvent) => { if (box.current?.contains(e.target as Node)) { her.current?.freeze(false); return } thumb = true; window.clearTimeout(free); her.current?.freeze(true) }
    const lift = (e: TouchEvent) => { if (!thumb || e.touches.length) return; window.clearTimeout(free); free = window.setTimeout(() => { thumb = false; her.current?.freeze(false) }, 900) }
    const on = { capture: true, passive: true }; window.addEventListener('touchstart', down, on); window.addEventListener('touchend', lift, on); window.addEventListener('touchcancel', lift, on)
    const q = (s: string) => root.current?.querySelector<HTMLElement>(s) ?? null, dock = () => q('.ap-dock')!
    const say = (a: Aria, l: Line) => { const ms = 2600 + l.text.length * 45; said.current = { key: l.key, till: performance.now() + ms, n: said.current.n }; a.say(l.text, ms); return ms }
    const poke = () => {
      const a = her.current; if (!a) return true
      a.freeze(false)
      const s = said.current, ls = now.current.lines
      if (s.key && performance.now() < s.till) { const k = s.key; said.current = { till: 0, n: s.n }; a.hush(); now.current.open(k); return true }
      said.current.n = (s.n + 1) % ls.length; const l = ls[said.current.n]
      a.act(async () => { a.pose({ aR: 2.3, mouth: 1 }, 'happy'); const ms = say(a, l); await a.wait(900); a.pose({}, 'open'); await a.wait(ms - 900) })
      return true
    }
    /** Up to the card it is about, and back. Only when that card is in front of you. */
    const tell = (a: Aria, l: Line) => a.act(async () => {
      const card = q('.ap-slot[data-k="w:waiting"] .ap-two'), pages = q('.ap-pages'), r = card?.getBoundingClientRect(), there = !!card && !!r && r.left >= 0 && r.right <= window.innerWidth + 2 && r.top > 120 && (!pages || pages.scrollLeft < 4)
      if (there) await a.jump(card, 0.84)
      a.pose({ aL: 2.1, mouth: 1 }, 'wow'); const ms = say(a, l); await a.wait(1100); a.pose({}, 'open'); await a.wait(ms - 1100)
      if (there) await a.jump(dock(), 0.86)
    })
    const start = window.setTimeout(() => {
      const idle = (f: () => void) => (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(f, { timeout: 3000 }) : window.setTimeout(f, 200))
      idle(() => void import('@/lib/aria-live/character').then(c => {
        if (off || !box.current || !dock() || !c.can3D()) return
        const size = () => (window.innerHeight < 700 ? 17 : 20), ledges = () => [dock(), q('.ap-slot[data-k="w:waiting"] .ap-two')].filter((e): e is HTMLElement => !!e)
        const a = her.current = c.createAria({ stage: box.current, calm: true, stay: true, size, home: dock, ledges, usable: () => true, window: { w: 170, h: 190 }, start: { x: box.current.clientWidth * 0.86, y: -60 }, onPoke: poke, onLost: () => { her.current?.destroy(); her.current = null } })
        a.rest(now.current.resting)
        let beat = 0
        life = window.setInterval(() => { beat++; if (!thumb && performance.now() > quiet.current) a.freeze(a.ready && !a.busy && beat > 8 && beat % 10 > 2) }, 500)
        tick = window.setInterval(() => {
          const l = now.current.lines[0]
          if (!a.ready || a.busy || now.current.resting || document.hidden || !l?.key || told.current === l.key) return
          told.current = l.key; tell(a, l)
        }, 2500)
      }).catch(() => { /* without her the home screen is the same */ }))
    }, 2600)
    return () => { off = true; window.clearTimeout(start); window.clearInterval(tick); window.clearInterval(life); window.clearTimeout(free); window.removeEventListener('touchstart', down, on); window.removeEventListener('touchend', lift, on); window.removeEventListener('touchcancel', lift, on); her.current?.destroy(); her.current = null }
  }, [root])
  return <div ref={box} className="ap-aria" />
}
