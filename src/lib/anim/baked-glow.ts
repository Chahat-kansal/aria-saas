// FEEL-1 move 17 — pre-baked light layers.
//
// The aurora orbs used to be a radial gradient with a LARGE `filter: blur(40–120px)` on an element
// that also runs an infinite scale/opacity animation. Blur cost grows with radius × layer size and is
// the single most common web-animation performance problem (Motion, "Web Animation Performance Tier
// List", Nov 2025) — on a cheap POS tablet the compositor re-runs it as the layer animates.
//
// This module computes, once, what that blur would have produced — the source profile convolved with
// the same Gaussian CSS uses (`blur(σ)` is a standard deviation) — and emits it as a plain
// `radial-gradient` on a box enlarged by the blur's reach. Same centre, same colour, same falloff, no
// filter: the animation now moves a static texture (transform + opacity only, compositor tier S).
//
// Pure and deterministic. Call it at module scope (results are constants), never per render.

export type GlowShape =
  /** CSS `radial-gradient(circle, rgba(c, alpha), transparent <fadeAt>)` filling a W×W box */
  | 'radial'
  /** a solid colour disc of diameter W (element with border-radius:50% and a flat background) */
  | 'disc'

export interface GlowSource {
  /** box width = height of the original element, px */
  size: number
  rgb: [number, number, number]
  /** peak alpha of the source (1 for a solid disc) */
  alpha: number
  /** the Gaussian σ the original `filter: blur(σpx)` used, px */
  blur: number
  shape?: GlowShape
  /** for 'radial': where along the gradient ray the colour reaches transparent (default 0.7 = 70%) */
  fadeAt?: number
  /** number of colour stops to emit (default 24) */
  stops?: number
}

export interface BakedGlow {
  /** enlarged box side, px */
  width: number
  height: number
  /** negative margin that keeps the enlarged box centred where the original was */
  margin: number
  background: string
  /** the sampled blurred profile, alpha at radius r (px) — exposed for tests */
  profile: { r: number; alpha: number }[]
}

/** Source alpha at distance rho (px) from centre. */
export function sourceAlpha(src: GlowSource, rho: number): number {
  const shape = src.shape ?? 'radial'
  if (shape === 'disc') return rho <= src.size / 2 ? src.alpha : 0
  // `circle` with no size keyword = farthest-corner: ray length is half the box diagonal.
  const rayLen = (src.size * Math.SQRT2) / 2
  const r0 = (src.fadeAt ?? 0.7) * rayLen
  const clip = src.size / 2 // border-radius: 50% clips at the inscribed circle
  if (rho > clip) return 0
  // Premultiplied interpolation to `transparent` keeps the colour and ramps alpha linearly.
  return Math.max(0, src.alpha * (1 - rho / r0))
}

/** Outer radius of the source (px) — beyond this the source is 0. */
export function sourceExtent(src: GlowSource): number {
  const shape = src.shape ?? 'radial'
  if (shape === 'disc') return src.size / 2
  const rayLen = (src.size * Math.SQRT2) / 2
  return Math.min(src.size / 2, (src.fadeAt ?? 0.7) * rayLen)
}

/** e^{-x}·I0(x), the exponentially scaled modified Bessel function (Abramowitz & Stegun 9.8.1–9.8.2). */
export function besselI0e(x: number): number {
  const ax = Math.abs(x)
  if (ax <= 3.75) {
    const t = (ax / 3.75) ** 2
    const i0 = 1 + t * (3.5156229 + t * (3.0899424 + t * (1.2067492 + t * (0.2659732 + t * (0.0360768 + t * 0.0045813)))))
    return i0 * Math.exp(-ax)
  }
  const t = 3.75 / ax
  const p = 0.39894228 + t * (0.01328592 + t * (0.00225319 + t * (-0.00157565 + t * (0.00916281 +
    t * (-0.02057706 + t * (0.02635537 + t * (-0.01647633 + t * 0.00392377)))))))
  return p / Math.sqrt(ax)
}

/**
 * Alpha at radius r of the source after a 2-D Gaussian blur of standard deviation sigma.
 * Radially symmetric convolution:  g(r) = ∫ f(ρ)·(ρ/σ²)·exp(−(r−ρ)²/2σ²)·I0e(rρ/σ²) dρ
 */
export function blurredAlpha(src: GlowSource, r: number, steps = 400): number {
  const sigma = src.blur
  if (sigma <= 0) return sourceAlpha(src, r)
  const extent = sourceExtent(src)
  const s2 = sigma * sigma
  const h = extent / steps
  let sum = 0
  for (let i = 0; i < steps; i++) {
    const rho = (i + 0.5) * h
    const f = sourceAlpha(src, rho)
    if (f === 0) continue
    sum += f * (rho / s2) * Math.exp(-((r - rho) ** 2) / (2 * s2)) * besselI0e((r * rho) / s2) * h
  }
  return sum
}

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp

/** Bake a blurred glow into a static radial gradient on an enlarged, re-centred box. */
export function bakeGlow(src: GlowSource): BakedGlow {
  const reach = sourceExtent(src) + 3 * src.blur // past 3σ the blurred alpha is negligible
  const half = Math.ceil(reach)
  const width = half * 2
  const margin = -(half - src.size / 2)
  const n = Math.max(4, src.stops ?? 24)
  const profile: { r: number; alpha: number }[] = []
  for (let i = 0; i < n; i++) {
    const r = (half * i) / (n - 1)
    profile.push({ r, alpha: i === n - 1 ? 0 : blurredAlpha(src, r) })
  }
  const [cr, cg, cb] = src.rgb
  const stops = profile.map(p => `rgba(${cr},${cg},${cb},${round(p.alpha, 4)}) ${round((p.r / half) * 100, 2)}%`)
  return {
    width,
    height: width,
    margin,
    background: `radial-gradient(circle closest-side, ${stops.join(', ')})`,
    profile,
  }
}

/** Inline-style fragment for a baked glow (replaces `background` + `filter` on the orb). */
export function bakedGlowStyle(src: GlowSource): { width: number; height: number; margin: number; background: string } {
  const b = bakeGlow(src)
  return { width: b.width, height: b.height, margin: b.margin, background: b.background }
}
