import { useEffect, useState } from 'react'
import type { Transition } from 'framer-motion'

export const springs = {
  snappy: { type: 'spring', stiffness: 400, damping: 30 } as const,
  smooth: { type: 'spring', stiffness: 200, damping: 25 } as const,
  bounce: { type: 'spring', stiffness: 300, damping: 15 } as const,
  gentle: { type: 'spring', stiffness: 100, damping: 20 } as const,
}

export const staggerContainer = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.04, delayChildren: 0.08 } },
}

export const staggerItem = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0,
    transition: { type: 'spring', stiffness: 200, damping: 25 } },
}

export function useReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReduced(mq.matches)
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])
  return reduced
}

/* ───────────────────────────────────────────────────────────────────────────
 * FEEL-1 move 16 — THE motion tokens. Every duration, easing and spring in the
 * app should come from here (framer-motion is the one motion library in use;
 * `motion` is installed but imported nowhere — do not add a third).
 *
 * Timing is asymmetric (Next.js view-transitions guide, 2026): exits leave
 * fast (150ms), entries arrive after (210ms), movement takes longer (400ms).
 * Seconds for framer-motion; `durationMs` mirrors them for CSS/WAAPI.
 * ─────────────────────────────────────────────────────────────────────────── */

export const duration = {
  /** exits, hovers, small state flips */
  fast: 0.15,
  /** entries — fade/reveal after the exit has gone */
  base: 0.21,
  /** movement — slides, morphs, layout travel */
  slow: 0.4,
} as const

export const durationMs = {
  fast: 150,
  base: 210,
  slow: 400,
} as const

/** Cubic-bezier control points (framer-motion `ease` arrays; `cssEase` for CSS). */
export const ease = {
  /** default for most UI: quick start, soft settle */
  standard: [0.22, 1, 0.36, 1] as [number, number, number, number],
  /** entries / reveals — expo-out, decelerates hard */
  enter: [0.16, 1, 0.3, 1] as [number, number, number, number],
  /** exits — accelerates away, never lingers */
  exit: [0.4, 0, 1, 1] as [number, number, number, number],
} as const

export const cssEase = {
  standard: 'cubic-bezier(0.22, 1, 0.36, 1)',
  enter: 'cubic-bezier(0.16, 1, 0.3, 1)',
  exit: 'cubic-bezier(0.4, 0, 1, 1)',
} as const

/** Additional named springs for values already used in the app (identical numbers). */
export const moreSprings = {
  /** card hover lift (marketing hero cards) */
  lift: { type: 'spring', stiffness: 300, damping: 20 } as const,
  /** tab indicator pill (community bottom nav) */
  tab: { type: 'spring', stiffness: 420, damping: 34 } as const,
  /** modal / sheet arrival (daily briefing) */
  sheet: { type: 'spring', stiffness: 300, damping: 28 } as const,
}

/* ── Motion tiers ─────────────────────────────────────────────────────────
 *  full    — everything as designed.
 *  low     — cheap tablet / data saver: tweens instead of springs, no glass
 *            (solid tint instead of backdrop-filter). Same durations.
 *  reduced — prefers-reduced-motion: no travel, opacity cues only, instant.
 * ───────────────────────────────────────────────────────────────────────── */

export type MotionTier = 'full' | 'low' | 'reduced'

export interface MotionTierSignals {
  prefersReducedMotion?: boolean
  /** navigator.hardwareConcurrency */
  hardwareConcurrency?: number
  /** navigator.deviceMemory (GB; Chromium only, capped at 8) */
  deviceMemory?: number
  /** navigator.connection.saveData */
  saveData?: boolean
}

/** Low-end threshold: 4 GB RAM or 4 logical cores or fewer. */
export const LOW_END = { maxDeviceMemoryGb: 4, maxCores: 4 } as const

/** Pure: decide the tier from device signals. Unknown signals never downgrade. */
export function resolveMotionTier(s: MotionTierSignals): MotionTier {
  if (s.prefersReducedMotion) return 'reduced'
  if (s.saveData) return 'low'
  if (typeof s.deviceMemory === 'number' && s.deviceMemory > 0 && s.deviceMemory <= LOW_END.maxDeviceMemoryGb) return 'low'
  if (typeof s.hardwareConcurrency === 'number' && s.hardwareConcurrency > 0 && s.hardwareConcurrency <= LOW_END.maxCores) return 'low'
  return 'full'
}

/** Read the signals from the browser. Server / non-browser: all unknown → 'full'. */
export function readMotionTierSignals(): MotionTierSignals {
  if (typeof window === 'undefined') return {}
  const nav = window.navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  return {
    prefersReducedMotion: typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : undefined,
    hardwareConcurrency: nav.hardwareConcurrency,
    deviceMemory: nav.deviceMemory,
    saveData: nav.connection?.saveData,
  }
}

/** Client hook: the current tier, live-updating on prefers-reduced-motion changes. SSR renders 'full'. */
export function useMotionTier(): MotionTier {
  const [tier, setTier] = useState<MotionTier>('full')
  useEffect(() => {
    const update = () => setTier(resolveMotionTier(readMotionTierSignals()))
    update()
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  return tier
}

/**
 * Adapt a designed transition to a tier.
 *  full    → unchanged.
 *  low     → a spring becomes a `duration.base` tween on `ease.standard` (delay kept).
 *  reduced → instant (`duration: 0`), delay dropped.
 */
export function tierTransition(tier: MotionTier, t: Transition): Transition {
  if (tier === 'reduced') return { duration: 0 }
  if (tier === 'low' && (t as { type?: unknown }).type === 'spring') {
    const delay = (t as { delay?: number }).delay
    const out: Transition = { type: 'tween', duration: duration.base, ease: ease.standard }
    return delay !== undefined ? { ...out, delay } : out
  }
  return t
}

/** Distance an element may travel in this tier (reduced → 0, keeps opacity cues only). */
export function tierOffset(tier: MotionTier, px: number): number {
  return tier === 'reduced' ? 0 : px
}

/** Whether backdrop-filter glass is affordable in this tier (low → solid tint instead). */
export function glassAllowed(tier: MotionTier): boolean {
  return tier !== 'low'
}
