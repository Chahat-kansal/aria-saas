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
  it('white type on a coloured button is left alone; dark type is not', () => {
    expect(darkDecl('color', '#fff')).toBeNull()
    expect(darkDecl('color', '#8A5D07')).toBe('#F0C069')
    expect(darkDecl('background', '#fff')).toBe('var(--card)')
  })
})
