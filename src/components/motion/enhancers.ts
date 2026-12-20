'use client'
/**
 * MICRO-10 — motion that attaches to an element Aria already renders, by ref, so wiring a
 * micro-interaction into an existing surface is one attribute and never a restructure:
 *
 *   <button ref={magnetic}>      03 Magnetic Button     (fine pointer only)
 *   <div ref={originPop}>        07 Origin-Aware Menu   (grows out of the tap that opened it)
 *   <div ref={velocityTilt}>     09 Velocity Tilt       (pointer/drag velocity, spring settle)
 *   searchGrow(inputEl)          08 Search Expand       (an always-open search box grows from its icon)
 *
 * Each is a plain callback ref, safe in a `.map`. They clean themselves up: anything they keep is
 * dropped as soon as the element leaves the document. Under reduced motion they do nothing at all.
 * They never use `transform` on an element that already has one inline (magnetic uses the separate
 * `translate` property), so no existing layout or animation is overwritten.
 */
import { prefersReducedMotion, hasFinePointer, magneticOffset, originFor, tiltFromVelocity, springStep, springAtRest, currentMotionTier } from './motion-core'
import { durationMs, cssEase } from '@/lib/motion'

/** Pointer-following effects (03, 09) run only on the full tier: not under reduced motion, not on a low-end device. */
const fullTier = () => { try { return currentMotionTier() === 'full' } catch { return false } }

// ── shared: the last pointer-down point (for 07) ────────────────────────────────────────────────
let lastPoint: { x: number; y: number; t: number } | null = null
let pointWatch = false
function watchPointer() {
  if (pointWatch || typeof document === 'undefined') return
  pointWatch = true
  document.addEventListener('pointerdown', e => { lastPoint = { x: e.clientX, y: e.clientY, t: Date.now() } }, { capture: true, passive: true })
}
if (typeof document !== 'undefined') watchPointer()

/** Where the opener was: the last tap if it was in the last second, else the focused element (keyboard). */
export function openerPoint(nowMs = Date.now()): { x: number; y: number } | null {
  if (lastPoint && nowMs - lastPoint.t < 1000) return { x: lastPoint.x, y: lastPoint.y }
  const a = typeof document !== 'undefined' ? document.activeElement : null
  if (a && a !== document.body && 'getBoundingClientRect' in a) {
    const r = (a as HTMLElement).getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }
  return null
}

// ── 07 ORIGIN-AWARE MENU ────────────────────────────────────────────────────────────────────────
const popped = new WeakSet<Element>()
export function originPop(el: HTMLElement | null): void {
  if (!el || popped.has(el)) return
  popped.add(el)
  if (prefersReducedMotion() || typeof el.animate !== 'function') return
  const r = el.getBoundingClientRect()
  el.style.transformOrigin = originFor(openerPoint(), r)
  el.animate(
    [{ opacity: 0, transform: 'scale(.86)' }, { opacity: 1, transform: 'scale(1)' }],
    { duration: durationMs.base, easing: cssEase.enter },
  )
}

// ── 08 SEARCH EXPAND (for a search box that is already open) ────────────────────────────────────
export function searchGrow(el: HTMLElement | null): void {
  if (!el || prefersReducedMotion() || typeof el.animate !== 'function') return
  const w = el.getBoundingClientRect().width || 240
  el.animate(
    [{ clipPath: `inset(0 ${Math.max(0, w - 44)}px 0 0 round 22px)`, opacity: 0.6 }, { clipPath: 'inset(0 0 0 0 round 8px)', opacity: 1 }],
    { duration: durationMs.slow, easing: cssEase.enter },
  )
}

// ── 03 MAGNETIC ─────────────────────────────────────────────────────────────────────────────────
const magnets = new Set<HTMLElement>()
let magnetFrame = 0
let magnetPt: { x: number; y: number } | null = null
function magnetMove(e: PointerEvent) {
  if (e.pointerType !== 'mouse') return
  magnetPt = { x: e.clientX, y: e.clientY }
  if (!magnetFrame) magnetFrame = requestAnimationFrame(magnetApply)
}
function magnetApply() {
  magnetFrame = 0
  for (const el of Array.from(magnets)) {
    if (!el.isConnected) { magnets.delete(el); continue }
    if (!magnetPt || (el as HTMLButtonElement).disabled) { el.style.translate = ''; continue }
    const o = magneticOffset(magnetPt.x, magnetPt.y, el.getBoundingClientRect())
    el.style.translate = o.x || o.y ? `${o.x.toFixed(1)}px ${o.y.toFixed(1)}px` : ''
  }
  if (magnets.size === 0) document.removeEventListener('pointermove', magnetMove)
}
export function magnetic(el: HTMLElement | null): void {
  if (!el || magnets.has(el)) return
  if (prefersReducedMotion() || !fullTier() || !hasFinePointer()) return
  if (magnets.size === 0) document.addEventListener('pointermove', magnetMove, { passive: true })
  magnets.add(el)
  el.style.transition = [el.style.transition, 'translate .25s cubic-bezier(.34,1.4,.64,1)'].filter(Boolean).join(',')
}
/** Test hook: how many elements are magnetised right now. */
export const magnetCount = () => magnets.size

// ── 09 VELOCITY TILT ────────────────────────────────────────────────────────────────────────────
const tilted = new WeakSet<Element>()
export function velocityTilt(el: HTMLElement | null): void {
  if (!el || tilted.has(el)) return
  tilted.add(el)
  if (prefersReducedMotion() || !fullTier() || typeof requestAnimationFrame === 'undefined') return
  const base = el.style.transform
  let rx = 0, ry = 0, vrx = 0, vry = 0
  let last: { x: number; y: number; t: number } | null = null
  let frame = 0
  let prevT = 0
  const paint = () => { el.style.transform = (base ? base + ' ' : '') + `perspective(800px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)` }
  const loop = (t: number) => {
    const dt = prevT ? t - prevT : 16
    prevT = t
    const a = springStep(rx, vrx, dt); rx = a.x; vrx = a.v
    const b = springStep(ry, vry, dt); ry = b.x; vry = b.v
    if (springAtRest(rx, vrx) && springAtRest(ry, vry)) { rx = ry = vrx = vry = 0; el.style.transform = base; frame = 0; prevT = 0; return }
    paint()
    frame = requestAnimationFrame(loop)
  }
  const kick = () => { if (!frame) { prevT = 0; frame = requestAnimationFrame(loop) } }
  el.addEventListener('pointermove', e => {
    const now = e.timeStamp || performance.now()
    if (last && now > last.t) {
      const dt = now - last.t
      const tgt = tiltFromVelocity((e.clientX - last.x) / dt, (e.clientY - last.y) / dt)
      rx += (tgt.rx - rx) * 0.5
      ry += (tgt.ry - ry) * 0.5
      paint()
      kick()
    }
    last = { x: e.clientX, y: e.clientY, t: now }
  }, { passive: true })
  el.addEventListener('pointerleave', () => { last = null; kick() }, { passive: true })
  el.addEventListener('pointercancel', () => { last = null; kick() }, { passive: true })
}
