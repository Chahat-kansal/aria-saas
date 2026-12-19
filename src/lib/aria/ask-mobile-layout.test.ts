import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'

/**
 * ASK-MOBILE-3 (D/E) — layout + contrast facts of the Ask Aria sheet that a phone depends on.
 * No browser in CI here, so D is checked as geometry from the sheet's own numbers: the pill's top
 * edge must sit below the caption's bottom edge.
 */
const css = readFileSync('src/styles/ask-aria-transition.css', 'utf8')
const px = (re: RegExp, s: string) => Number(s.match(re)?.[1] ?? NaN)

describe('D — back pill clears the caption below 760px', () => {
  const mobile = css.match(/@media\(max-width:760px\)\{([\s\S]*?)\n\}/)?.[1] ?? ''
  it('has a phone-width rule for both the pill and the composer strip', () => {
    expect(mobile).toMatch(/\.back\{/)
    expect(mobile).toMatch(/\.ax-surface\.work \.write\{padding-bottom:\d+px\}/)
  })
  it('pill top edge (bottom + 2×padding + line) is below the caption (stage pad 22 + write pad)', () => {
    const writePad = px(/\.write\{padding-bottom:(\d+)px\}/, mobile)
    const backRule = mobile.match(/\.back\{([^}]*)\}/)?.[1] ?? ''
    const bottom = px(/bottom:(\d+)px/, backRule)
    const padV = px(/padding:(\d+)px/, backRule)
    const line = 18
    const stagePad = px(/\.ax-surface\.work \.stage\{[^}]*padding:\d+px \d+px (\d+)px/, css)
    expect(stagePad).toBe(22)
    expect(bottom + 2 * padV + line).toBeLessThan(stagePad + writePad)
  })
})
