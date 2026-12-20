import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'fs'
import path from 'path'

// FIX-ROUND-8 — phone audit 6 (/home/claude/reports/Phone audit sixth pass.md), rows W4–W8, V11, N20.
// W1 is tested in lib/integrations/import-status.test.ts, W2/W3 in lib/aria/all-clear-verdict.test.ts,
// W7 in lib/aria/bas-quarter-facts.test.ts. Mutation checks are recorded in docs/aria/RUN-FIX-ROUND-8.md.

const SRC = path.join(__dirname, '../..')
const src = (p: string) => readFileSync(path.join(SRC, p), 'utf8')
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(f) && !/\.test\./.test(f)) out.push(p)
  }
  return out
}

describe('W4 — Fraunces is loaded, and inline stacks use the loaded face', () => {
  const layout = src('app/layout.tsx')
  it('root layout loads Fraunces through next/font (italic) and exposes --font-fraunces on <body>', () => {
    expect(layout).toMatch(/import \{[^}]*\bFraunces\b[^}]*\} from 'next\/font\/google'/)
    expect(layout).toMatch(/const fraunces = Fraunces\(\{[^}]*style: \['normal', 'italic'\][^}]*variable: '--font-fraunces'/)
    expect(layout).toMatch(/<body className=\{`[^`]*\$\{fraunces\.variable\}/)
  })
  // next/font serves the face under a generated family name, so a literal 'Fraunces' in an inline style never
  // matches it. Every inline fontFamily naming Fraunces must go through the variable (fallback kept).
  // Exempt: the POS terminal page (CLAUDE.md: terminal page edits are additive only) — listed in the run log.
  const EXEMPT = [/app\/pos\/\(fullscreen\)\/terminal\/page\.tsx$/]
  it('no inline fontFamily names Fraunces without var(--font-fraunces, …)', () => {
    const off: string[] = []
    for (const f of walk(SRC)) {
      if (EXEMPT.some(r => r.test(f))) continue
      readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
        if (!/fontFamily/.test(l)) return
        for (const m of l.matchAll(/(['"])((?:(?!\1).)*)\1/g)) {
          const v = m[2]
          if (/Fraunces/.test(v) && !/var\(--font-(fraunces|display), /.test(v)) off.push(`${path.relative(SRC, f)}:${i + 1}  ${v}`)
        }
      })
    }
    expect(off).toEqual([])
  })
})
