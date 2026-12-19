import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { venueClock } from './venue-clock'

// BRAIN-QUALITY-3 P4 — "Morning." at 18:45 Sydney (07:45 UTC): the surface greeted from the
// browser clock. The greeting now comes from the server, computed in the venue's zone.
const root = join(__dirname, '..', '..', '..')
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('venue greeting', () => {
  it('07:45 UTC on 19 Dec is evening in Melbourne', () => {
    expect(venueClock('Australia/Melbourne', new Date('2026-12-19T07:45:00Z')).greeting).toBe('evening')
  })
  it('ax-context computes the greeting in the business zone', () => {
    const src = code(readFileSync(join(root, 'src/lib/aria/ax-context.ts'), 'utf8'))
    expect(src).toMatch(/greeting: currentGreeting\(tz\)/)
    expect(src).toMatch(/todayAEST\(tz\)/)
  })
  it('the surface prefers the server greeting over the browser clock', () => {
    const src = code(readFileSync(join(root, 'src/components/ask-aria-ax/AskAriaTransition.tsx'), 'utf8'))
    expect(src).toMatch(/ctx\?\.greeting \? GREETING_WORD\[ctx\.greeting\] : greeting\(new Date\(\)\)/)
  })
})
