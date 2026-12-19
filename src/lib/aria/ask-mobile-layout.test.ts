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

/** WCAG 2.x relative-luminance contrast, for #rrggbb. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  }
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

describe('E — suggested-question chips meet WCAG AA on the welcome surface', () => {
  const tokens = Object.fromEntries([...css.matchAll(/--([a-z0-9-]+):(#[0-9A-Fa-f]{6})/g)].map(m => [m[1], m[2]]))
  const rule = css.match(/\.ax-surface\{--sugg-ink:[^}]*\}/)?.[0] ?? ''
  const resolve = (v: string) => v.startsWith('var(--') ? tokens[v.slice(6, -1)] : v
  it('defines chip ink + background on .ax-surface', () => {
    expect(rule).toMatch(/--sugg-ink:/)
    expect(rule).toMatch(/--sugg-bg:/)
  })
  it('chip text is ≥ 4.5:1 on the chip and on the lightest surface stop', () => {
    const ink = resolve(rule.match(/--sugg-ink:([^;}]+)/)?.[1] ?? '')
    const bg = resolve(rule.match(/--sugg-bg:([^;}]+)/)?.[1] ?? '')
    expect(contrast(ink, bg)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(ink, '#EFF3FF')).toBeGreaterThanOrEqual(4.5)
    // the old colour, for the record: it failed
    expect(contrast('#d1d5db', '#ffffff')).toBeLessThan(4.5)
  })
  it('ChatSuggestions reads the tokens (fallback = the old dark-canvas colour)', () => {
    const tsx = readFileSync('src/components/aria/ChatSuggestions.tsx', 'utf8')
    expect(tsx).toContain("color: 'var(--sugg-ink, #d1d5db)'")
  })
})
