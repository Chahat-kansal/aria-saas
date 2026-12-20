/**
 * MICRO-10 — the pure logic behind Aria's ten micro-interactions. No React, no DOM writes: every
 * number a component animates comes from a function here, so the behaviour is unit-tested rather
 * than eyeballed. Components in this folder are thin shells over these.
 *
 * The one rule every piece obeys: when the OS asks for reduced motion, nothing moves. The
 * interaction still WORKS (a toggle toggles, a hold-to-confirm still needs two deliberate acts),
 * it just happens instantly.
 */

import { resolveMotionTier, readMotionTierSignals, type MotionTier } from '@/lib/motion'

export const ARIA_FOREST = '#2D5240'
export const ARIA_SAGE = '#7FB897'

/**
 * The app's motion tier, from the ONE canonical source (src/lib/motion.ts, FEEL-1): 'reduced' when
 * the OS asks for reduced motion, 'low' on a cheap tablet / data saver, else 'full'.
 */
export function currentMotionTier(): MotionTier {
  return resolveMotionTier(readMotionTierSignals())
}

/**
 * True when the user has asked the OS for reduced motion. With no argument this is the canonical
 * tier (src/lib/motion.ts); a window-like argument is read directly (tests). Server → false.
 */
export function prefersReducedMotion(win?: { matchMedia?: (q: string) => { matches: boolean } }): boolean {
  if (win === undefined) {
    if (typeof window === 'undefined') return false
    try { return currentMotionTier() === 'reduced' } catch { return false }
  }
  try { return !!win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

/** True for a fine pointer that can hover (mouse / trackpad). Phones and tablets → false. */
export function hasFinePointer(win: { matchMedia?: (q: string) => { matches: boolean } } | undefined =
  typeof window !== 'undefined' ? window : undefined): boolean {
  try { return !!win?.matchMedia?.('(hover: hover) and (pointer: fine)').matches } catch { return false }
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

// ── 01 TOGGLE SQUASH ────────────────────────────────────────────────────────────────────────────
/**
 * The thumb's scale at travel progress p (0..1). It stretches along the travel axis mid-flight and
 * squashes on the cross axis, volume roughly preserved, then lands at exactly 1×1.
 */
export function squashScale(p: number, amount = 0.32): { sx: number; sy: number } {
  const t = clamp(p, 0, 1)
  const bulge = Math.sin(Math.PI * t) // 0 → 1 → 0
  const sx = 1 + amount * bulge
  return { sx, sy: 1 / sx }
}

// ── 02 HOLD TO CONFIRM ──────────────────────────────────────────────────────────────────────────
export type HoldState = 'idle' | 'holding' | 'armed' | 'done'

export interface HoldControllerOptions {
  /** How long the press must be held, ms. */
  duration: number
  onConfirm: () => void
  onChange?: (state: HoldState, progress: number) => void
  /** How long a tap-armed button waits for the second tap before disarming, ms. */
  armWindow?: number
  /** Reduced motion: no hold at all — the two-tap confirm is the only path. */
  reducedMotion?: boolean
  now?: () => number
  schedule?: (fn: () => void) => unknown
  cancelSchedule?: (h: unknown) => void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (h: unknown) => void
}

/**
 * The hold-to-confirm state machine. Two ways to confirm, both deliberate:
 *   1. press and hold for `duration` (pointer or Enter/Space held) — the ring fills, release early
 *      and nothing happens;
 *   2. the accessible fallback: a short press ARMS the button ("Tap again to confirm"), and a second
 *      press within `armWindow` confirms. Screen readers (whose double-tap is a short press) and
 *      anyone who cannot hold use this path. Reduced motion uses only this path.
 * It never confirms on a single short press.
 */
export function createHoldController(o: HoldControllerOptions) {
  const now = o.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()))
  const schedule = o.schedule ?? ((fn: () => void) => (typeof requestAnimationFrame !== 'undefined' ? requestAnimationFrame(fn) : setTimeout(fn, 16)))
  const cancelSchedule = o.cancelSchedule ?? ((h: unknown) => {
    if (typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(h as number); else clearTimeout(h as ReturnType<typeof setTimeout>)
  })
  const setTimer = o.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const clearTimer = o.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>))
  const armWindow = o.armWindow ?? 4000

  let state: HoldState = 'idle'
  let progress = 0
  let startedAt = 0
  let frame: unknown = null
  let armTimer: unknown = null
  let wasArmed = false
  let pressed = false

  const emit = () => o.onChange?.(state, progress)
  const stopFrame = () => { if (frame != null) { cancelSchedule(frame); frame = null } }
  const stopArm = () => { if (armTimer != null) { clearTimer(armTimer); armTimer = null } }

  function confirm() {
    stopFrame(); stopArm()
    state = 'done'; progress = 1; emit()
    o.onConfirm()
  }
  function arm() {
    stopArm()
    state = 'armed'; progress = 0; emit()
    armTimer = setTimer(() => { armTimer = null; if (state === 'armed') { state = 'idle'; emit() } }, armWindow)
  }
  function tick() {
    frame = null
    if (state !== 'holding') return
    progress = clamp((now() - startedAt) / o.duration, 0, 1)
    if (progress >= 1) { confirm(); return }
    emit()
    frame = schedule(tick)
  }

  return {
    get state() { return state },
    get progress() { return progress },
    /** Pointer down / key down. */
    press() {
      if (state === 'done' || pressed) return
      pressed = true
      wasArmed = state === 'armed'
      if (o.reducedMotion) return // reduced motion: no fill — the release decides (arm, or confirm if armed)
      stopArm()
      state = 'holding'; progress = 0; startedAt = now(); emit()
      frame = schedule(tick)
    },
    /** Pointer up / key up. Returns true when this release confirmed. */
    release(): boolean {
      if (!pressed) return false
      pressed = false
      if (state === 'done') return false
      stopFrame()
      if (wasArmed) { wasArmed = false; confirm(); return true }
      arm(); return false
    },
    /** Pointer left / cancelled / blurred: drop the hold, never confirm. */
    cancel() {
      stopFrame()
      if (state === 'holding') { if (wasArmed) arm(); else { state = 'idle'; progress = 0; emit() } }
      pressed = false
      wasArmed = false
    },
    /** A click with no press before it (assistive tech): arm, or confirm if armed. */
    activate(): boolean {
      if (state === 'done') return false
      if (state === 'armed') { confirm(); return true }
      arm(); return false
    },
    reset() { stopFrame(); stopArm(); state = 'idle'; progress = 0; wasArmed = false; pressed = false; emit() },
    dispose() { stopFrame(); stopArm() },
  }
}
export type HoldController = ReturnType<typeof createHoldController>

// ── 03 MAGNETIC ─────────────────────────────────────────────────────────────────────────────────
export interface RectLike { left: number; top: number; width: number; height: number }

/**
 * How far the element follows a pointer at (px,py). Inside `radius` (px beyond the element's edge)
 * it pulls toward the pointer by `strength` of the distance from centre, eased out at the edge of
 * the field, never more than `max` px. Outside the field → 0,0.
 */
export function magneticOffset(px: number, py: number, r: RectLike, radius = 40, strength = 0.3, max = 10): { x: number; y: number } {
  const cx = r.left + r.width / 2
  const cy = r.top + r.height / 2
  const dx = px - cx
  const dy = py - cy
  const reachX = r.width / 2 + radius
  const reachY = r.height / 2 + radius
  if (Math.abs(dx) > reachX || Math.abs(dy) > reachY) return { x: 0, y: 0 }
  const falloff = 1 - Math.max(Math.abs(dx) / reachX, Math.abs(dy) / reachY) ** 2
  return { x: clamp(dx * strength * falloff, -max, max), y: clamp(dy * strength * falloff, -max, max) }
}

// ── 04 TAB PILL ─────────────────────────────────────────────────────────────────────────────────
/** The pill's box for the active tab, relative to its container (scroll included). */
export function pillBox(tab: RectLike, container: RectLike, scrollLeft = 0, scrollTop = 0): RectLike {
  return { left: tab.left - container.left + scrollLeft, top: tab.top - container.top + scrollTop, width: tab.width, height: tab.height }
}

// ── 07 ORIGIN-AWARE MENU ────────────────────────────────────────────────────────────────────────
/**
 * transform-origin for a popover that should grow out of the point that opened it. The point is
 * clamped into the popover's own box so the origin is always on an edge or inside it.
 */
export function originFor(point: { x: number; y: number } | null, menu: RectLike): string {
  if (!point || !menu.width || !menu.height) return '50% 0%'
  const x = clamp(point.x - menu.left, 0, menu.width)
  const y = clamp(point.y - menu.top, 0, menu.height)
  return Math.round(x) + 'px ' + Math.round(y) + 'px'
}

// ── 09 VELOCITY TILT ────────────────────────────────────────────────────────────────────────────
/**
 * Tilt (degrees) from pointer velocity (px/ms): a fast move to the right rolls the card right, a
 * fast move down tips it forward. Capped at `max` degrees.
 */
export function tiltFromVelocity(vx: number, vy: number, max = 8, gain = 6): { rx: number; ry: number } {
  return { rx: clamp(-vy * gain, -max, max), ry: clamp(vx * gain, -max, max) }
}

/** One step of a damped spring toward 0: returns the new value and velocity. */
export function springStep(x: number, v: number, dtMs: number, stiffness = 170, damping = 18): { x: number; v: number } {
  const dt = Math.min(dtMs, 48) / 1000
  const a = -stiffness * x - damping * v
  const nv = v + a * dt
  return { x: x + nv * dt, v: nv }
}

/** True once a spring has effectively stopped. */
export const springAtRest = (x: number, v: number) => Math.abs(x) < 0.01 && Math.abs(v) < 0.01

// ── 06 BUTTON → PROGRESS ────────────────────────────────────────────────────────────────────────
export type ProgressPhase = 'idle' | 'working' | 'success' | 'error'

/** What an async action's settlement means for the button: `false` or a throw is a failure. */
export async function settle(run: () => Promise<unknown>): Promise<'success' | 'error'> {
  try { const r = await run(); return r === false ? 'error' : 'success' } catch { return 'error' }
}

// ── 10 LIQUID HEART ─────────────────────────────────────────────────────────────────────────────
/**
 * The liquid surface as an SVG path across a `w`-wide box: a sine wave whose baseline sits at
 * `level` (0 = empty, bottom; 1 = full, top) and whose phase moves with `phase` (radians).
 */
export function wavePath(level: number, phase: number, w = 24, h = 24, amp = 1.6): string {
  const base = h - clamp(level, 0, 1) * (h + amp * 2) + amp
  const pts: string[] = []
  for (let i = 0; i <= 12; i++) {
    const x = (i / 12) * w
    const y = base + Math.sin(phase + (i / 12) * Math.PI * 2) * amp
    pts.push((i === 0 ? 'M' : 'L') + x.toFixed(2) + ' ' + y.toFixed(2))
  }
  return pts.join(' ') + ' L' + w + ' ' + h + ' L0 ' + h + ' Z'
}

/** Burst particle end positions: n dots evenly around a circle of radius r (px). */
export function burstPoints(n = 6, r = 16): Array<{ x: number; y: number }> {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2
    return { x: Math.round(Math.cos(a) * r * 100) / 100, y: Math.round(Math.sin(a) * r * 100) / 100 }
  })
}
