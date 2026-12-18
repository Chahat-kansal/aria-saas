// FEEL-1 move 16 — the motion tokens module and its tiers.
import { describe, it, expect } from 'vitest'
import {
  duration, durationMs, ease, cssEase, springs, moreSprings,
  resolveMotionTier, tierTransition, tierOffset, glassAllowed, LOW_END,
} from './motion'

describe('motion tokens', () => {
  it('timing is asymmetric: exit < enter < move (150 / 210 / 400ms)', () => {
    expect(durationMs).toEqual({ fast: 150, base: 210, slow: 400 })
    expect(duration.fast).toBeLessThan(duration.base)
    expect(duration.base).toBeLessThan(duration.slow)
  })

  it('seconds and milliseconds never drift apart', () => {
    for (const k of Object.keys(duration) as (keyof typeof duration)[]) {
      expect(Math.round(duration[k] * 1000)).toBe(durationMs[k])
    }
  })

  it('css easings are the same curves as the framer arrays', () => {
    for (const k of Object.keys(ease) as (keyof typeof ease)[]) {
      expect(cssEase[k]).toBe(`cubic-bezier(${ease[k].join(', ')})`)
    }
  })

  it('migrated springs keep the exact numbers their call sites used', () => {
    expect(springs.smooth).toMatchObject({ stiffness: 200, damping: 25 })      // FadeUp
    expect(moreSprings.lift).toMatchObject({ stiffness: 300, damping: 20 })   // HeroCards
    expect(moreSprings.tab).toMatchObject({ stiffness: 420, damping: 34 })    // BottomNav
    expect(moreSprings.sheet).toMatchObject({ stiffness: 300, damping: 28 })  // DailyBriefingModal
  })
})

describe('resolveMotionTier', () => {
  it('no signals → full (unknown never downgrades)', () => {
    expect(resolveMotionTier({})).toBe('full')
  })
  it('prefers-reduced-motion wins over everything', () => {
    expect(resolveMotionTier({ prefersReducedMotion: true, deviceMemory: 8, hardwareConcurrency: 16 })).toBe('reduced')
    expect(resolveMotionTier({ prefersReducedMotion: true, saveData: true, deviceMemory: 2 })).toBe('reduced')
  })
  it('cheap tablet → low', () => {
    expect(resolveMotionTier({ deviceMemory: 2, hardwareConcurrency: 8 })).toBe('low')
    expect(resolveMotionTier({ deviceMemory: LOW_END.maxDeviceMemoryGb })).toBe('low')
    expect(resolveMotionTier({ hardwareConcurrency: 4 })).toBe('low')
    expect(resolveMotionTier({ saveData: true, deviceMemory: 8 })).toBe('low')
  })
  it('capable device → full', () => {
    expect(resolveMotionTier({ deviceMemory: 8, hardwareConcurrency: 8, saveData: false, prefersReducedMotion: false })).toBe('full')
  })
  it('zero / bogus readings are treated as unknown', () => {
    expect(resolveMotionTier({ deviceMemory: 0, hardwareConcurrency: 0 })).toBe('full')
  })
})

describe('tier adapters', () => {
  const spring = { ...springs.smooth, delay: 0.3 }
  it('full leaves the designed transition untouched', () => {
    expect(tierTransition('full', spring)).toBe(spring)
    expect(tierOffset('full', 28)).toBe(28)
    expect(glassAllowed('full')).toBe(true)
  })
  it('low swaps springs for a base tween, keeps delay, drops glass', () => {
    expect(tierTransition('low', spring)).toEqual({ type: 'tween', duration: duration.base, ease: ease.standard, delay: 0.3 })
    const tween = { duration: 0.15 }
    expect(tierTransition('low', tween)).toBe(tween)
    expect(tierOffset('low', 28)).toBe(28)
    expect(glassAllowed('low')).toBe(false)
  })
  it('reduced is instant with no travel', () => {
    expect(tierTransition('reduced', spring)).toEqual({ duration: 0 })
    expect(tierOffset('reduced', 28)).toBe(0)
  })
})
