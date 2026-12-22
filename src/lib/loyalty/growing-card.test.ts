// STEAL-1 P5 — the card shows real progress and stands still for anyone who asked for that.
// MUTATION CHECK (docs/aria/RUN-STEAL-1.md): `>=` -> `>` in the open test goes red.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { growth, stemPath, stemPoint } from './growing-card'
import type { RewardProgress } from './closest-reward'

const stamps = (have: number, need = 10): RewardProgress => have >= need
  ? { unit: 'stamps', have, ready: { name: 'Free item', need }, next: null }
  : { unit: 'stamps', have, ready: null, next: { name: 'Free item', need, left: need - have } }
const open = (p: RewardProgress) => growth(p).marks.filter(m => m.open).length

describe('growth', () => {
  it('one flower per stamp, and the reward only at the end', () => {
    for (let n = 0; n < 10; n++) { expect(open(stamps(n))).toBe(n); expect(growth(stamps(n)).done).toBe(false) }
    expect(growth(stamps(10))).toMatchObject({ fraction: 1, done: true })
    expect(growth(stamps(13)).fraction).toBe(1)
  })
  it('awkward card sizes still match exactly', () => { for (const need of [3, 6, 7, 9, 12]) for (let n = 0; n < need; n++) expect(open(stamps(n, need))).toBe(n) })
  it('points: the stem is have / need of the next reward', () => {
    const g = growth({ unit: 'points', have: 110, ready: null, next: { name: 'Any Pastry', need: 150, left: 40 } })
    expect(g.fraction).toBeCloseTo(110 / 150); expect(g.marks.filter(m => m.open)).toHaveLength(7)
  })
  it('nothing yet: no stem, no flowers', () => expect(growth(stamps(0))).toMatchObject({ fraction: 0, newest: -1, done: false }))
  it('the grown stem ends where the progress ends', () => {
    const p = stemPoint(0.3); expect(stemPath(0.3).split('L').pop()).toBe(p.x.toFixed(2) + ' ' + p.y.toFixed(2))
  })
})

it('reduced motion turns every animation off', () => {
  const src = readFileSync('src/components/loyalty/GrowingCard.tsx', 'utf8')
  const animated = Array.from(src.matchAll(/^(\.gc-[a-z]+) \{[^}]*animation:/gm)).map(m => m[1])
  const off = /prefers-reduced-motion: reduce\) \{([^{]*)\{ animation: none \}/.exec(src)![1]
  expect(animated).toHaveLength(3)
  for (const c of animated) expect(off).toContain(c)
})
