import { describe, it, expect, vi } from 'vitest'
import {
  createHoldController, squashScale, magneticOffset, pillBox, originFor, tiltFromVelocity, springStep, springAtRest,
  settle, wavePath, burstPoints, prefersReducedMotion, hasFinePointer,
} from './motion-core'

/**
 * MICRO-10 — the logic under the ten micro-interactions. The hold-to-confirm machine is the one
 * that guards money and deletion, so it gets the most cases: a short press NEVER confirms, letting
 * go early cancels, the two-press fallback works, and reduced motion has no hold at all.
 * MUTATION CHECK (P1): make `release()` call confirm() whenever wasArmed is false → "a short press
 * never confirms" goes red.
 */
function rig(opts: { reducedMotion?: boolean; duration?: number } = {}) {
  let t = 0
  const frames: Array<() => void> = []
  const timers: Array<{ fn: () => void; at: number }> = []
  const onConfirm = vi.fn()
  const ctl = createHoldController({
    duration: opts.duration ?? 900, reducedMotion: opts.reducedMotion, onConfirm,
    now: () => t,
    schedule: fn => { frames.push(fn); return frames.length },
    cancelSchedule: () => { frames.length = 0 },
    setTimer: (fn, ms) => { timers.push({ fn, at: t + ms }); return timers.length },
    clearTimer: () => { timers.length = 0 },
  })
  const advance = (ms: number) => {
    const end = t + ms
    while (t < end) {
      t = Math.min(end, t + 16)
      const f = frames.splice(0); f.forEach(fn => fn())
      for (const x of timers.splice(0)) { if (x.at <= t) x.fn(); else timers.push(x) }
    }
  }
  return { ctl, onConfirm, advance }
}

describe('02 hold to confirm — the state machine', () => {
  it('a full hold confirms exactly once, at the duration', () => {
    const { ctl, onConfirm, advance } = rig()
    ctl.press()
    advance(500)
    expect(ctl.state).toBe('holding')
    expect(ctl.progress).toBeGreaterThan(0.4)
    expect(onConfirm).not.toHaveBeenCalled()
    advance(500)
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(ctl.state).toBe('done')
    expect(ctl.release()).toBe(false)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('a short press never confirms — it arms instead', () => {
    const { ctl, onConfirm, advance } = rig()
    ctl.press(); advance(200)
    expect(ctl.release()).toBe(false)
    expect(onConfirm).not.toHaveBeenCalled()
    expect(ctl.state).toBe('armed')
  })

  it('releasing early cancels the fill — progress returns to 0 and no more frames run', () => {
    const { ctl, onConfirm, advance } = rig()
    ctl.press(); advance(400)
    ctl.release()
    expect(ctl.progress).toBe(0)
    advance(2000)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('accessible fallback: a second short press within the window confirms', () => {
    const { ctl, onConfirm, advance } = rig()
    ctl.press(); advance(100); ctl.release()
    advance(1000)
    ctl.press(); advance(100)
    expect(ctl.release()).toBe(true)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('the armed state expires — a second press after the window only arms again', () => {
    const { ctl, onConfirm, advance } = rig()
    ctl.press(); ctl.release()
    advance(4100)
    expect(ctl.state).toBe('idle')
    ctl.press(); ctl.release()
    expect(onConfirm).not.toHaveBeenCalled()
    expect(ctl.state).toBe('armed')
  })

  it('cancel (pointer left / scroll / blur) never confirms, even when armed', () => {
    const { ctl, onConfirm, advance } = rig()
    ctl.press(); advance(300); ctl.cancel()
    expect(ctl.state).toBe('idle')
    ctl.press(); ctl.release() // armed
    ctl.press(); ctl.cancel()
    expect(onConfirm).not.toHaveBeenCalled()
    expect(ctl.state).toBe('armed')
  })

  it('assistive-tech click: first activate arms, second confirms', () => {
    const { ctl, onConfirm } = rig()
    expect(ctl.activate()).toBe(false)
    expect(ctl.state).toBe('armed')
    expect(ctl.activate()).toBe(true)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('reduced motion: no hold fill at all — holding forever does nothing, two presses confirm', () => {
    const { ctl, onConfirm, advance } = rig({ reducedMotion: true })
    ctl.press(); advance(5000)
    expect(ctl.state).not.toBe('holding')
    expect(onConfirm).not.toHaveBeenCalled()
    ctl.release()
    expect(ctl.state).toBe('armed')
    ctl.press(); ctl.release()
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('a release with no press before it does nothing', () => {
    const { ctl, onConfirm } = rig()
    expect(ctl.release()).toBe(false)
    expect(ctl.state).toBe('idle')
    expect(onConfirm).not.toHaveBeenCalled()
  })
})

describe('media queries', () => {
  it('reduced motion and fine pointer read matchMedia, and fail closed without it', () => {
    expect(prefersReducedMotion({ matchMedia: q => ({ matches: q.includes('reduce') }) })).toBe(true)
    expect(prefersReducedMotion({ matchMedia: () => ({ matches: false }) })).toBe(false)
    expect(prefersReducedMotion(undefined)).toBe(false)
    expect(hasFinePointer({ matchMedia: () => ({ matches: false }) })).toBe(false)
    expect(hasFinePointer({})).toBe(false)
  })
})

describe('01 / 03 / 04 / 07 / 09 / 06 / 10 geometry and physics', () => {
  it('squash: rest is exactly 1×1 at both ends, stretched in the middle, area preserved', () => {
    expect(squashScale(0)).toEqual({ sx: 1, sy: 1 })
    const end = squashScale(1)
    expect(end.sx).toBeCloseTo(1, 10); expect(end.sy).toBeCloseTo(1, 10)
    const mid = squashScale(0.5)
    expect(mid.sx).toBeGreaterThan(1.2)
    expect(mid.sx * mid.sy).toBeCloseTo(1, 10)
  })

  it('magnetic: pulls toward the pointer inside the field, capped, and is zero outside it', () => {
    const r = { left: 100, top: 100, width: 40, height: 40 }
    const near = magneticOffset(130, 120, r)
    expect(near.x).toBeGreaterThan(0); expect(near.y).toBe(0)
    expect(Math.abs(magneticOffset(155, 155, r).x)).toBeLessThanOrEqual(10)
    expect(magneticOffset(400, 400, r)).toEqual({ x: 0, y: 0 })
    expect(magneticOffset(120, 120, r)).toEqual({ x: 0, y: 0 })
  })

  it('pill box is relative to the container and includes its scroll', () => {
    expect(pillBox({ left: 150, top: 20, width: 60, height: 32 }, { left: 100, top: 10, width: 300, height: 50 }, 40))
      .toEqual({ left: 90, top: 10, width: 60, height: 32 })
  })

  it('origin: the opener point, clamped onto the menu; centre-top when unknown', () => {
    const menu = { left: 100, top: 200, width: 200, height: 100 }
    expect(originFor({ x: 290, y: 190 }, menu)).toBe('190px 0px')
    expect(originFor({ x: 50, y: 500 }, menu)).toBe('0px 100px')
    expect(originFor(null, menu)).toBe('50% 0%')
  })

  it('tilt follows velocity direction and is capped; the spring settles to rest', () => {
    const t = tiltFromVelocity(1, 0)
    expect(t.ry).toBeGreaterThan(0); expect(t.rx === 0).toBe(true)
    expect(tiltFromVelocity(0, 1).rx).toBeLessThan(0)
    expect(tiltFromVelocity(100, 0).ry).toBe(8)
    let s = { x: 8, v: 0 }
    for (let i = 0; i < 400 && !springAtRest(s.x, s.v); i++) s = springStep(s.x, s.v, 16)
    expect(springAtRest(s.x, s.v)).toBe(true)
  })

  it('button→progress: false and throws are failures, anything else succeeds', async () => {
    expect(await settle(async () => false)).toBe('error')
    expect(await settle(async () => { throw new Error('x') })).toBe('error')
    expect(await settle(async () => undefined)).toBe('success')
    expect(await settle(async () => true)).toBe('success')
  })

  it('liquid: empty sits below the box, full above it; burst points are evenly around', () => {
    const y0 = (p: string) => Number(p.split(' ')[1])
    expect(y0(wavePath(0, 0))).toBeGreaterThanOrEqual(24)
    expect(y0(wavePath(1, 0))).toBeLessThanOrEqual(0)
    const pts = burstPoints(4, 10)
    expect(pts).toHaveLength(4)
    expect(pts[0]).toEqual({ x: 0, y: -10 })
  })
})
