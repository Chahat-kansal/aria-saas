// PHONE-PASS (23 Dec 2026) — the faults that kept coming back one screen at a time, as rails. Each message says what to do.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'

const SRC = join(__dirname, '..', '..')
const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(f) && !/\.test\./.test(f) ? [p] : [] })
// Warehouse is parked; the classic Ask page and Ask's own surfaces have their own dark and light rules.
const SKIP = /warehouse|ask-aria\/|dev\//
const pages = [...walk(join(SRC, 'app', 'dashboard')), ...walk(join(SRC, 'components', 'dashboard'))].map(p => ({ rel: relative(SRC, p).split('\\').join('/'), text: readFileSync(p, 'utf8') })).filter(p => !SKIP.test(p.rel))

describe('a save the page never checks', () => {
  // Fire-and-forget on purpose: the owner did not press "save".
  const BACKGROUND = /action-feedback|daily-briefing|setup-guide|setup\/progress|businesses\/switch|price\/ledger|kiosk-share|onboarding|session-seen/
  it('uses saveFetch, so a refusal is on screen (lib/api/save-fetch.ts)', () => {
    const off: string[] = []
    for (const { rel, text } of pages) {
      const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const visit = (n: ts.Node): void => {
        if (ts.isExpressionStatement(n)) {
          let e: ts.Expression = n.expression
          if (ts.isAwaitExpression(e)) e = e.expression
          if (ts.isCallExpression(e) && e.expression.getText(sf) === 'fetch' && /method: ?['"](POST|PUT|PATCH|DELETE)/.test(e.arguments[1]?.getText(sf) ?? '') && !BACKGROUND.test(e.arguments[0].getText(sf)))
            off.push(rel + ':' + (sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1))
        }
        ts.forEachChild(n, visit)
      }
      visit(sf)
    }
    expect(off).toEqual([])
  })
})

describe('text an owner can read on the dark screens', () => {
  it('is never white under 50% (it measured 1.9 to 4.4 to 1; the floor is 4.5)', () => {
    const off: string[] = []
    for (const { rel, text } of pages) text.split('\n').forEach((l, i) => {
      for (const m of l.matchAll(/(?<![\w-])text-(?:\[rgba\(255, ?255, ?255, ?(0?\.\d+)\)\]|white\/(\d+)\b)|\bcolor: ?'rgba\(255, ?255, ?255, ?(0?\.\d+)\)'/g)) {
        const a = m[1] ? Number(m[1]) : m[2] ? Number(m[2]) / 100 : Number(m[3])
        if (a > 0.15 && a < 0.5) off.push(`${rel}:${i + 1} ${m[0]}`)
      }
    })
    expect(off).toEqual([])
  })
})

describe('a stored time on a screen', () => {
  it('goes through lib/ui/venue-time.ts, never a slice of the UTC string', () => {
    const files = [...pages, ...['app/staff', 'app/staff-portal', 'app/owner', 'components/staff'].flatMap(d => walk(join(SRC, d)).map(p => ({ rel: relative(SRC, p).split('\\').join('/'), text: readFileSync(p, 'utf8') })))]
    const off = files.flatMap(({ rel, text }) => text.split('\n').flatMap((l, i) => /\b\w+(_at|clock_in|clock_out|scheduled_for)\??\.slice\((0, ?16|11, ?16|0, ?10)\)/.test(l) && !/certified_at/.test(l) ? [`${rel}:${i + 1}`] : []))
    expect(off).toEqual([])
  })
})

describe('a page drawn on the server', () => {
  it('names a zone for every date and time it writes: the server’s own clock is UTC', () => {
    const off = [...walk(join(SRC, 'app', 'dashboard')), ...walk(join(SRC, 'app', 'owner')), ...walk(join(SRC, 'app', 'quote')), ...walk(join(SRC, 'app', 'share'))].flatMap(p => {
      const text = readFileSync(p, 'utf8')
      if (/^\s*(?:\/\/[^\n]*\n\s*)*['"]use client['"]/.test(text)) return []
      return text.split('\n').flatMap((l, i) => /toLocale(Date|Time)String\(/.test(l) && !/timeZone/.test(l) ? [`${relative(SRC, p)}:${i + 1}`] : [])
    })
    expect(off).toEqual([])
  })
})

describe('phone rules in globals.css', () => {
  const css = readFileSync(join(SRC, 'app', 'globals.css'), 'utf8'), phone = css.slice(css.indexOf('PHONE-PASS'))
  it('controls are finger-sized and switches keep their shape', () => {
    expect(phone).toMatch(/#main-content button:is\(:has\(> svg:only-child\), \[aria-label\]\)[^{]*\{ min-width: 40px; \}/)
    // On every button it let a scrolling tab row shrink its tabs to 40px and print them over each other.
    expect(phone).not.toMatch(/#main-content button:not\([^{]*\{ min-width/)
  })
  it('the card rule reads the labels PhoneTables writes, and the shell mounts it', () => {
    expect(phone).toContain('content: attr(data-label)')
    expect(readFileSync(join(SRC, 'components', 'dashboard', 'DashboardShell.tsx'), 'utf8')).toMatch(/<PhoneTables \/>/)
  })
})
