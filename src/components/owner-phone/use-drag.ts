'use client'
/**
 * ARIA-PHONE-2 — one place that decides what a moving thumb means. `pick` is asked once, as soon as the thumb has clearly moved; if it
 * answers with a movement, the page stops scrolling and everything follows the thumb. If it answers nothing, the browser scrolls as usual.
 */
import { useEffect, useRef, type RefObject } from 'react'
import { Speed } from '@/lib/owner-phone/motion'

export interface Drag { move: (dx: number, dy: number, e: PointerEvent) => void; end: (vx: number, vy: number, e: PointerEvent) => void }
export function useDrag(root: RefObject<HTMLElement>, pick: (dx: number, dy: number, from: PointerEvent) => Drag | null, held: RefObject<boolean>) {
  const latest = useRef(pick); latest.current = pick
  useEffect(() => {
    const el = root.current
    if (!el) return
    let from: PointerEvent | null = null, drag: Drag | null = null, asked = false, quiet = 0
    const sx = new Speed(), sy = new Speed()
    let lastMove: PointerEvent | null = null
    /** The phone can take a touch away without a word: a three-finger screenshot, a call, its own back gesture. Whatever was being moved is let go of where it was, never left half way with the next touch ignored. */
    const lost = () => { const d = drag, e = lastMove ?? from; from = null; drag = null; if (d && e) d.end(0, 0, e) }
    const hidden = () => { if (document.visibilityState !== 'visible') lost() }
    const fingers = (e: TouchEvent) => { if (e.type === 'touchstart' ? e.touches.length > 1 : e.touches.length === 0) window.setTimeout(() => { if (drag) lost() }, e.type === 'touchstart' ? 0 : 60) }
    const down = (e: PointerEvent) => { if (e.isPrimary && drag) lost(); if (!e.isPrimary || e.button > 0 || drag) return; from = e; asked = false; sx.add(e.clientX, e.timeStamp); sy.add(e.clientY, e.timeStamp) }
    const move = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.pointerId) return
      lastMove = e
      sx.add(e.clientX, e.timeStamp); sy.add(e.clientY, e.timeStamp)
      const dx = e.clientX - from.clientX, dy = e.clientY - from.clientY
      if (!drag && !asked && Math.hypot(dx, dy) > 6) { asked = true; drag = latest.current(dx, dy, from) }
      drag?.move(dx, dy, e)
    }
    const up = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.pointerId) return
      const d = drag
      from = null; drag = null
      if (!d) return
      quiet = e.timeStamp
      const off = e.type === 'pointercancel'
      d.end(off ? 0 : sx.at(e.timeStamp), off ? 0 : sy.at(e.timeStamp), e)
    }
    const touch = (e: TouchEvent) => { if ((drag || held.current) && e.cancelable) e.preventDefault() }
    const click = (e: MouseEvent) => { if (quiet && e.timeStamp - quiet < 80) { e.preventDefault(); e.stopPropagation() } quiet = 0 }
    el.addEventListener('pointerdown', down); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
    window.addEventListener('blur', lost); document.addEventListener('visibilitychange', hidden); for (const k of ['touchstart', 'touchend', 'touchcancel'] as const) window.addEventListener(k, fingers, { passive: true, capture: true })
    el.addEventListener('touchmove', touch, { passive: false }); el.addEventListener('click', click, true)
    return () => { window.removeEventListener('blur', lost); document.removeEventListener('visibilitychange', hidden); for (const k of ['touchstart', 'touchend', 'touchcancel'] as const) window.removeEventListener(k, fingers, { capture: true }); el.removeEventListener('pointerdown', down); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); el.removeEventListener('touchmove', touch); el.removeEventListener('click', click, true) }
  }, [root, held])
}
