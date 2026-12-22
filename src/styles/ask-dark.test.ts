import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildDark, darkDecl } from '../../scripts/ask-dark-css.mjs'

const read = (f: string) => readFileSync(join(__dirname, f), 'utf8')

describe('ASK-LOOK-1 dark mode for Ask', () => {
  it('the dark sheet matches the light one — run: node scripts/ask-dark-css.mjs', () => {
    expect(read('ask-aria-dark.css')).toBe(buildDark(read('ask-aria-transition.css')))
  })
  it('no white panel survives in the dark sheet', () => {
    const bad = read('ask-aria-dark.css').split('\n').filter(l => /background(-color)?:\s*(#fff\b|#ffffff\b|rgba\(255,\s*255,\s*255,\s*(\.[3-9]|0\.[3-9]|1))/i.test(l))
    expect(bad).toEqual([])
  })
  it('no bare element rule: it would strip the colour from Send and the other filled buttons', () => {
    expect(read('ask-aria-dark.css')).not.toMatch(/html\[data-ax-dark\] (button|textarea|input)\s*[{,]/)
  })
  it('a row in a room keeps a readable title on a phone: its buttons go underneath and wrap', () => {
    const css = read('ask-aria-transition.css')
    expect(css).toMatch(/\.ax-room \.nt>span:nth-child\(2\)\{flex:1 1 calc\(100% - 40px\)\}/)
    expect(css).toMatch(/\.ax-room-acts\{flex:1 1 100%/)
    expect(css.lastIndexOf('overflow-wrap:break-word')).toBeGreaterThan(css.lastIndexOf('.nt .h,.nt .s{overflow-wrap:anywhere}'))
  })
  it('white type on a coloured button is left alone; dark type is not', () => {
    expect(darkDecl('color', '#fff')).toBeNull()
    expect(darkDecl('color', '#8A5D07')).toBe('#F0C069')
    expect(darkDecl('background', '#fff')).toBe('var(--card)')
  })
})

describe('FILES-1 — the send button in the dark', () => {
  it('turns blue when there is something to send: the grey resting rule must not outrank it', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/ask-aria-dark.css'), 'utf8')
    expect(css).toMatch(/html\[data-ax-dark\] \.brow \.send2\.ready\{background:linear-gradient/)
    expect(css).toMatch(/html\[data-ax-dark\] \.brow \.send2\.stop\{background:/)
  })
})
