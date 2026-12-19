import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DASHBOARD_NATIVE_BLOCK_TYPES, ARIA_DELEGATED_BLOCK_TYPES, delegatesToAriaRenderer } from './block-delegation'

const root = join(__dirname, '..', '..', '..')
const read = (f: string) => readFileSync(join(root, f), 'utf8')

/** Every `type: '<x>'` member of the AskBlock union (chart sub-types excluded). */
function askBlockTypes(): string[] {
  const src = read('src/lib/aria/ask-types.ts')
  const out = new Set<string>()
  for (const m of src.matchAll(/\btype: '([a-z_]+)'/g)) out.add(m[1]!)
  return [...out]
}
function handled(file: string): Set<string> {
  const src = read(file)
  const out = new Set<string>()
  for (const m of src.matchAll(/(?:block\.type === |case )'([a-z_]+)'/g)) out.add(m[1]!)
  return out
}

describe('ASK-PARITY-1 P2 — block renderer parity', () => {
  it('every AskBlock type is drawn natively or delegated — none falls to plain text', () => {
    const missing = askBlockTypes().filter(t => !DASHBOARD_NATIVE_BLOCK_TYPES.includes(t) && !ARIA_DELEGATED_BLOCK_TYPES.includes(t))
    expect(missing).toEqual([])
  })

  it('the native list matches what the dashboard renderer actually handles', () => {
    const dash = handled('src/components/dashboard/BlockRenderer.tsx')
    for (const t of DASHBOARD_NATIVE_BLOCK_TYPES) expect(dash.has(t), 'dashboard does not draw ' + t).toBe(true)
  })

  it('the aria renderer actually handles every delegated type', () => {
    const aria = handled('src/components/aria/BlockRenderer.tsx')
    for (const t of ARIA_DELEGATED_BLOCK_TYPES) expect(aria.has(t), 'aria renderer does not draw ' + t).toBe(true)
  })

  it('unknown types are NOT delegated (they keep the quiet text fallback)', () => {
    expect(delegatesToAriaRenderer('slides')).toBe(true)
    expect(delegatesToAriaRenderer('lead')).toBe(false)
    expect(delegatesToAriaRenderer('made_up')).toBe(false)
    expect(delegatesToAriaRenderer(undefined)).toBe(false)
  })

  it('the dashboard renderer delegates before its fallback, and the default surface asks for light', () => {
    const src = read('src/components/dashboard/BlockRenderer.tsx')
    // The branch must be the bare guard and must render the aria renderer with this block — a first
    // version of this test only located the call and did NOT go red when the guard was short-
    // circuited with `false &&` (mutation check, P2). Pinned exactly now.
    const m = src.match(/\n\s*if \(delegatesToAriaRenderer\(block\.type\)\) \{\s*\n\s*return \([\s\S]{0,200}?<AriaBlockRenderer blocks=\{\[block\]\} onAction=\{onChoice\} theme=\{theme\} \/>/)
    expect(m, 'delegation branch missing or altered').not.toBeNull()
    expect(src.indexOf(m![0])).toBeLessThan(src.indexOf('// Graceful fallback'))
    expect(read('src/components/ask-aria-ax/AskAriaTransition.tsx')).toMatch(/<BlockRenderer block=\{b\} onChoice=\{ask\} theme="light" \/>/)
  })
})
