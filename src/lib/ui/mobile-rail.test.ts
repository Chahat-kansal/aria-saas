// FIX-MOBILE-2 (20 Dec 2026) — guards the phone layout rail in globals.css.
// The rules are CSS, so this asserts the two things that silently break them: the rule leaving the
// ≤640px media block (it would then change desktop) and a component dropping the class it hooks.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const css = readFileSync(join(root, 'app', 'globals.css'), 'utf8')
const start = css.indexOf('FIX-MOBILE-2 (20 Dec 2026) — phone layout rail')
const block = start >= 0 ? css.slice(start) : ''

describe('phone layout rail (globals.css)', () => {
  it('lives inside a max-width: 640px media query', () => {
    expect(block).toMatch(/@media \(max-width: 640px\) \{/)
  })
  it.each(['.aria-fab-talk', '.aria-fab-brain', '.aria-brain-drawer', '.m-stat-row', '.m-tab-scroll', '.m-stack', '.m-table-scroll', '.m-wrap'])(
    'defines %s only inside the phone block', cls => {
      const outside = css.slice(0, start)
      expect(block.includes(cls + ' ') || block.includes(cls + ' {') || block.includes(cls + ',')|| block.includes(cls + ' >') || block.includes(cls + '::')).toBe(true)
      expect(outside.includes(cls + ' {')).toBe(false)
    })
  it('gives the scrolling dashboard area bottom room so the floating buttons never cover the last item', () => {
    expect(block).toMatch(/main#main-content\.overflow-y-auto \{\s*padding-bottom:/)
  })
})

describe('floating buttons carry the rail classes', () => {
  it('Talk to Aria button', () => {
    expect(readFileSync(join(root, 'components', 'AriaFloatingButton.tsx'), 'utf8')).toContain('className="aria-fab-talk"')
  })
  it('Aria Brain button and drawer', () => {
    const src = readFileSync(join(root, 'components', 'aria', 'AriaBrainPanel.tsx'), 'utf8')
    expect(src).toContain('className="aria-fab-brain"')
    expect(src).toContain('className="aria-brain-drawer"')
  })
})
