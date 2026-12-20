import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const SURFACE = read('src/components/ask-aria-ax/AskAriaTransition.tsx')
// FIX-HONESTY-1 — the welcome's pill and tagline strings moved to a pure, tested module so the setup
// stage can stop claiming "Connected" (phone audit, 20 Dec 2026). The copy assertions below now read
// BOTH files: the surface must route through welcomeCopy(), and the strings live in the module.
const COPY = read('src/lib/aria/ax-welcome-copy.ts')
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const jsx = (s: string) => code(s).replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

/**
 * S6 PHASE 5 — THE PROVENANCE PRINCIPLE, APPLIED TO PROSE.
 *
 * Aria does not invent numbers. It should not imply work it isn't doing either. Three claims sat on
 * the surface asserting continuous activity that nothing performs — Aria reads the business on load
 * and when asked, not "all day".
 *
 * ⚠️ WHAT WAS NOT WRONG, and why this is not corrected into an apology: the DOMAINS are real.
 * Sip has 95 products, 1,802 completed sales all-time, 4 active staff and 51 customers. "I have no
 * data" would be its own untruth. Only the continuity claim was removed.
 */
describe('S6 phase 5 · no claim of activity the product is not performing', () => {
  it('THE HEADLINE CASE: "watching ... all day" is gone', () => {
    // It sat above "Takings today A$0.00" on a business with nothing through the till.
    expect(jsx(SURFACE)).not.toMatch(/watching your stock, your money and your people/i)
    expect(jsx(SURFACE)).not.toMatch(/all day/i)
  })

  it('the idle status pill no longer claims to be watching', () => {
    expect(jsx(SURFACE)).not.toMatch(/'Watching your till'/)
    expect(jsx(SURFACE)).toMatch(/welcomeCopy\(ctx\?\.stage, null\)\.pill/)
    expect(code(COPY)).toMatch(/pill: 'Connected'/)
  })

  it('"Always on" is gone; the true half of that line stayed', () => {
    expect(jsx(SURFACE)).not.toMatch(/Always on/)
    expect(jsx(SURFACE)).toMatch(/Connected records only/)
  })

  it('AN EMPTY TILL IS STATED AS A FACT, calmly, not apologised for', () => {
    expect(code(COPY)).toMatch(/Nothing through the till yet today\./)
    // and not overcorrected into a claim of ignorance
    expect(jsx(SURFACE) + code(COPY)).not.toMatch(/I have no data|I can't see anything|nothing to show you/i)
  })

  it('the real domains are still named — they are backed by real rows', () => {
    // 95 products, 1,802 sales, 4 staff, 51 customers. Dropping these would be a different lie.
    // FIX-HONESTY-1: still true for a trading business; the SETUP stage says nothing is connected yet.
    expect(code(COPY)).toMatch(/Connected to your till, stock and people\./)
  })

  it('the takings figure is still shown when there is one', () => {
    expect(jsx(SURFACE)).toMatch(/welcomeCopy\(ctx\?\.stage, revenue \? formatAxFigure\(revenue\) : null\)\.tagline/)
    expect(code(COPY)).toMatch(/'Takings today ' \+ revenueText/)
  })

  it('SWEEP — no surviving continuous-activity verb in the surface copy', () => {
    // The class, not the three instances: any first-person claim of ongoing monitoring.
    const banned = [/\bI['’]ve been watching\b/i, /\bwatching your\b/i, /\bmonitoring your\b/i,
                    /\bkeeping an eye on\b/i, /\ball day\b/i, /\balways on\b/i]
    const offenders = banned.filter(re => re.test(jsx(SURFACE) + code(COPY))).map(String)
    expect(offenders, 'unsupported activity claim: ' + offenders.join(', ')).toEqual([])
  })

  it('MUTATION PROBE — the sweep can go red', () => {
    // Proves the assertion above is not passing merely because its regexes match nothing anywhere.
    // Mutating the CODE expression, not the bare string: my own explanatory comment contains
    // 'Connected', and a naive replace landed there instead — where jsx() strips it, so the
    // probe passed while proving nothing. Anchoring on the ternary makes it hit real code.
    // FIX-HONESTY-1: the pill string now lives in ax-welcome-copy.ts, so the probe mutates it there.
    const mutated = COPY.replace("pill: 'Connected'", "pill: 'Watching your till'")
    expect(mutated).not.toBe(COPY)
    expect(/\bwatching your\b/i.test(code(mutated))).toBe(true)
  })
})
