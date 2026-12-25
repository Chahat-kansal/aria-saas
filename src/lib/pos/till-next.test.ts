import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { modeFrom, TILL_DESIGNS, tillChoiceFrom, tillDesignFrom } from './till-design'

/**
 * TILL-NEXT — /pos/terminal-next is a copy of the till in a new design, on trial beside the current one.
 * Two copies drift. These fail when one till gains or loses something the other does not have. When one of the two
 * pages is deleted, delete this file with it. (What each tap sends is compared by scripts/pos/terminal-replay.mjs
 * --variant=terminal-next; that is run by hand.)
 */
const read = (p: string) => readFileSync(path.join(process.cwd(), 'src/app/pos/(fullscreen)', p), 'utf8')
const OLD = read('terminal/page.tsx'), NEW = read('terminal-next/page.tsx')
const all = (s: string, re: RegExp) => Array.from(new Set(Array.from(s.matchAll(re), m => m[1]))).sort()

/** Everything above the first screen is what the till does. Only these lines may differ. */
const logic = (s: string) => {
  const from = s.indexOf('export default function TerminalPage'), to = s.indexOf('if (!registerLoading && !registerIsOpen) {', from)
  expect(from).toBeGreaterThan(0); expect(to).toBeGreaterThan(from)
  return s.slice(from, to)
    .replace(/^.*TILL-NEXT.*\n/gm, '').replace(" ?? (scansFirst(businessId, foodVenue) ? 'search-first' : 'grid')", '').replace('[businessType, terminalLayoutOverride, businessId]', '[businessType, terminalLayoutOverride]')
    .replace(/^\s*change_shown:.*\n/gm, '').replace(', change_shown: prev.change_shown', '')
}

/** A selector list split at its own commas, not at those inside :is(…:not(…)). */
const topLevel = (s: string) => { let depth = 0, at = 0; const out: string[] = []; for (let i = 0; i < s.length; i++) { if (s[i] === '(') depth++; else if (s[i] === ')') depth--; else if (s[i] === ',' && !depth) { out.push(s.slice(at, i)); at = i + 1 } } return [...out, s.slice(at)] }

describe('the new till does what the current till does', () => {
  it('runs the same code between a tap and the server', () => { expect(logic(NEW)).toBe(logic(OLD)) })
  it('calls every server action the current till calls', () => {
    const re = /terminalActions\.(\w+)/g
    expect(all(OLD, re).length).toBeGreaterThan(20)
    expect(all(NEW, re)).toEqual(all(OLD, re))
  })
  it('can open and change everything the current till can', () => {
    const re = /\b(set[A-Z]\w+)\(/g
    expect(all(NEW, re)).toEqual(all(OLD, re))
  })
  it('has every panel, pop-up and link', () => {
    const gone = new Set(['AuroraCanvas', 'OrderTypeSelector', 'SearchIcon']) // a backdrop; redrawn as OrderTypes; an icon
    const re = /<([A-Z]\w+)[\s/>]/g, has = new Set(all(NEW, re))
    expect(all(OLD, re).filter(c => !has.has(c) && !gone.has(c))).toEqual([])
    for (const l of all(OLD, /['"](\/(?:pos|dashboard)\/?[\w/-]*)['"]/g)) expect(NEW).toContain(l)
    for (const t of ['takeaway', 'dine_in', 'pickup', 'delivery', 'drive_thru', 'phone']) expect(readFileSync(path.join(process.cwd(), 'src/components/pos/till-next/parts.tsx'), 'utf8')).toContain(`'${t}'`)
  })
  it('only styles its own page', () => {
    const css = read('terminal-next/till-next.css').replace(/\/\*[\s\S]*?\*\//g, '')
    const bare = Array.from(css.matchAll(/(?:^|[}{])\s*([^{}@]+)\{/g), m => m[1].trim()).flatMap(topLevel).map(s => s.trim())
      .filter(s => s && !/till-next|\.tn-|^(from|to|\d+%)$/.test(s))
    expect(bare).toEqual([])
  })
  it('the designs are looks and nothing else', () => {
    const css = read('terminal-next/till-designs.css').replace(/\/\*[\s\S]*?\*\//g, '')
    const rules = Array.from(css.matchAll(/(?:^|[}{])\s*([^{}@]+)\{/g), m => m[1].trim()).filter(Boolean)
    expect(rules.length).toBeGreaterThan(50)
    // Tiles is the till as it was: every rule names the design it belongs to, bar the picker itself
    expect(rules.filter(r => !/\.till-next/.test(r) || !/data-design|tn-design/.test(r))).toEqual([])
    expect(css).not.toMatch(/display:\s*none|visibility:\s*hidden|pointer-events|opacity:\s*0[;\s}]/)
    // the page only hands the name to the stylesheet; no code may ask which design is on
    expect(NEW.match(/tillDesign\b/g)?.length).toBe(2)
    expect(TILL_DESIGNS.map(d => d.id)).toEqual(['docket', 'counter', 'tiles'])
    expect([modeFrom('light'), modeFrom('dark'), modeFrom(null)]).toEqual(['light', 'dark', 'dark'])
    expect([tillDesignFrom('counter'), tillDesignFrom('nonsense'), tillDesignFrom(null)]).toEqual(['counter', 'docket', 'docket'])
  })
  it('the Terminal button opens what this device chose, and the current till until it chooses', () => {
    expect([null, 'nonsense', 'current', 'docket', 'counter', 'tiles'].map(tillChoiceFrom)).toEqual([null, null, null, 'docket', 'counter', 'tiles'])
    const layout = read('terminal/layout.tsx')
    expect(layout).toMatch(/choice === undefined\) return wait/) // never start one till and swap it for the other
    expect(layout).toMatch(/choice \? <NewTill \/> : <>\{children\}<\/>/)
    expect(NEW).toMatch(/href="\/pos\/terminal" onClick=\{leaveNewTill\}/) // or "Back to the current till" would come straight back here
  })
})
