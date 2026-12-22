/** STEAL-1 P5 — the geometry of GrowingCard. PURE: how far it has grown is have / need, nothing else. */
import type { RewardProgress } from './closest-reward'

const X0 = 16, X1 = 288, MID = 58, SWING = 26, WAVES = 1.5
export const stemPoint = (t: number) => ({ x: X0 + (X1 - X0) * t, y: MID + Math.sin(t * Math.PI * 2 * WAVES) * SWING })
export function stemPath(to = 1): string {
  const steps = Math.max(2, Math.ceil(72 * to))
  return Array.from({ length: steps + 1 }, (_, i) => { const p = stemPoint((to * i) / steps); return (i ? 'L' : 'M') + p.x.toFixed(2) + ' ' + p.y.toFixed(2) }).join('')
}

/** A card with more stamps than this shows tenths of the way instead of one flower per stamp. */
export const MAX_FLOWERS = 12
export interface Growth { fraction: number; done: boolean; marks: Array<{ at: number; open: boolean }>; newest: number }

export function growth(p: RewardProgress): Growth {
  const need = p.next?.need ?? p.ready?.need ?? 0
  const fraction = need > 0 ? Math.min(1, Math.max(0, p.have / need)) : 0
  const count = p.unit === 'stamps' && need <= MAX_FLOWERS ? need : 10
  // The last mark is the reward itself, drawn separately at the end of the stem.
  const marks = Array.from({ length: Math.max(0, count - 1) }, (_, i) => {
    const step = i + 1
    // Compared as whole numbers so 3 of 10 stamps can never lose a flower to rounding.
    return { at: step / count, open: need > 0 && p.have * count >= step * need }
  })
  let newest = -1
  marks.forEach((m, i) => { if (m.open) newest = i })
  return { fraction, done: need > 0 && p.have >= need, marks, newest: need > 0 && p.have >= need ? -1 : newest }
}
