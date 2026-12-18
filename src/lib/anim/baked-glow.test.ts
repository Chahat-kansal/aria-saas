// FEEL-1 move 17 — the baked glow must reproduce what `filter: blur(σ)` drew, without the filter.
import { describe, it, expect } from 'vitest'
import { bakeGlow, blurredAlpha, besselI0e, sourceAlpha, sourceExtent, type GlowSource } from './baked-glow'

/** Independent reference: brute-force 2-D Cartesian convolution with a Gaussian of std-dev σ. */
function bruteForce(src: GlowSource, r: number, step = 2): number {
  const ext = sourceExtent(src)
  const s2 = src.blur * src.blur
  const norm = 1 / (2 * Math.PI * s2)
  let sum = 0
  for (let x = -ext; x <= ext; x += step) {
    for (let y = -ext; y <= ext; y += step) {
      const f = sourceAlpha(src, Math.hypot(x, y))
      if (f === 0) continue
      sum += f * norm * Math.exp(-((x - r) ** 2 + y ** 2) / (2 * s2)) * step * step
    }
  }
  return sum
}

/** Alpha the emitted gradient paints at radius r (linear interpolation between stops). */
function gradientAlphaAt(b: ReturnType<typeof bakeGlow>, r: number): number {
  const p = b.profile
  if (r >= p[p.length - 1].r) return 0
  for (let i = 1; i < p.length; i++) {
    if (r <= p[i].r) {
      const t = (r - p[i - 1].r) / (p[i].r - p[i - 1].r)
      return p[i - 1].alpha + t * (p[i].alpha - p[i - 1].alpha)
    }
  }
  return 0
}

// The real sites, as they were written before FEEL-1.
const POS_SHELL_ORB: GlowSource = { size: 500, rgb: [139, 92, 246], alpha: 0.12, blur: 120 }
const POS_PAGE_SMALL: GlowSource = { size: 250, rgb: [139, 92, 246], alpha: 0.1, blur: 40 }
const REELS_BLOB: GlowSource = { size: 460, rgb: [45, 82, 64], alpha: 1, blur: 100, shape: 'disc' }

describe('besselI0e', () => {
  it('matches known values of e^-x·I0(x)', () => {
    expect(besselI0e(0)).toBeCloseTo(1, 6)
    expect(besselI0e(1)).toBeCloseTo(0.4657596, 5)
    expect(besselI0e(5)).toBeCloseTo(0.1835408, 5)
    expect(besselI0e(50)).toBeCloseTo(0.0565616, 5) // scipy.special.i0e(50)
  })
})

describe('blurredAlpha agrees with an independent brute-force convolution', () => {
  for (const [name, src] of [['POSShell orb', POS_SHELL_ORB], ['pos/page small orb', POS_PAGE_SMALL], ['reels disc', REELS_BLOB]] as const) {
    it(name, () => {
      const peak = bruteForce(src, 0)
      for (const r of [0, src.size * 0.25, src.size * 0.5, src.size * 0.5 + src.blur, src.size * 0.5 + 2 * src.blur]) {
        expect(Math.abs(blurredAlpha(src, r) - bruteForce(src, r))).toBeLessThan(0.02 * peak + 1e-6)
      }
    })
  }
})

describe('bakeGlow', () => {
  it('conserves the light: total alpha over the plane is the same before and after', () => {
    for (const src of [POS_SHELL_ORB, POS_PAGE_SMALL, REELS_BLOB]) {
      const b = bakeGlow(src)
      const integrate = (fn: (r: number) => number, R: number) => {
        let s = 0; const n = 2000; const h = R / n
        for (let i = 0; i < n; i++) { const r = (i + 0.5) * h; s += fn(r) * 2 * Math.PI * r * h }
        return s
      }
      const before = integrate(r => sourceAlpha(src, r), sourceExtent(src))
      const after = integrate(r => gradientAlphaAt(b, r), b.width / 2)
      expect(Math.abs(after - before) / before).toBeLessThan(0.03)
    }
  })

  it('the emitted gradient tracks the blurred profile everywhere (≤2% of peak)', () => {
    for (const src of [POS_SHELL_ORB, POS_PAGE_SMALL, REELS_BLOB]) {
      const b = bakeGlow(src)
      const peak = blurredAlpha(src, 0)
      for (let r = 0; r < b.width / 2; r += 5) {
        expect(Math.abs(gradientAlphaAt(b, r) - blurredAlpha(src, r))).toBeLessThan(0.02 * peak)
      }
    }
  })

  it('keeps the centre where the original element was, and uses no filter', () => {
    const b = bakeGlow(POS_SHELL_ORB)
    expect(b.width + 2 * b.margin).toBe(POS_SHELL_ORB.size)
    expect(b.width).toBe(b.height)
    expect(b.background.startsWith('radial-gradient(circle closest-side,')).toBe(true)
    expect(b.background).not.toMatch(/blur/)
    expect(b.background.trim().endsWith('rgba(139,92,246,0) 100%)')).toBe(true)
  })

  it('is deterministic (safe as a module-scope constant)', () => {
    expect(bakeGlow(POS_SHELL_ORB).background).toBe(bakeGlow(POS_SHELL_ORB).background)
  })
})

describe('baked-glows.generated.ts is in sync with glow-sources.ts', () => {
  it('every source is baked, and the committed constants equal a fresh bake', async () => {
    const { GLOW_SOURCES } = await import('./glow-sources')
    const { BAKED_GLOWS } = await import('./baked-glows.generated')
    expect(Object.keys(BAKED_GLOWS).sort()).toEqual(Object.keys(GLOW_SOURCES).sort())
    for (const [name, src] of Object.entries(GLOW_SOURCES)) {
      const fresh = bakeGlow(src)
      const committed = BAKED_GLOWS[name as keyof typeof BAKED_GLOWS]
      expect({ ...committed }).toEqual({ width: fresh.width, height: fresh.height, margin: fresh.margin, background: fresh.background })
    }
  })
})
