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

describe('W5 — Loyalty tab strip scrolls in place, not the page', () => {
  it('the 7-tab row carries m-tab-scroll (≤640px: nowrap + overflow-x inside the strip)', () => {
    const p = src('app/dashboard/loyalty/page.tsx')
    expect(p).toMatch(/<div className="m-tab-scroll" style=\{\{ display: 'flex', gap: 4, borderBottom/)
    const css = src('app/globals.css')
    expect(css).toMatch(/\.m-tab-scroll \{\s*display: flex !important; flex-wrap: nowrap !important; overflow-x: auto !important;/)
  })
})

describe('W6 — a page\'s own floating control dodges content like the 🧠/A buttons', () => {
  it('Website chat\'s Preview widget control opts in (except while the preview is open)', () => {
    const p = src('app/dashboard/website-chat/page.tsx')
    expect(p).toMatch(/className=\{`m-bottom-bar \$\{previewOpen \? '' : 'm-float-dodge '\}fixed bottom-6 right-6 z-30`\}/)
  })
  it('FabDodge probes m-float-dodge with the same rule and writes data-float-state', () => {
    const d = src('components/ui/FabDodge.tsx')
    expect(d).toMatch(/covering\(FLOAT_DODGE_SELECTOR\)/)
    expect(d).toMatch(/setAttribute\(FLOAT_STATE_ATTR, decideFabState\(/)
    expect(d).toMatch(/!e\.closest\(FLOAT_DODGE_SELECTOR\)/) // never counts itself as the content under it
  })
  it('CSS tucks it to a tab while covering and hides it while a field has focus (phone only)', () => {
    const css = src('app/globals.css')
    const phone = css.slice(css.indexOf('@media (max-width: 640px)'))
    expect(phone).toMatch(/body\[data-float-state="tucked"\] \.m-float-dodge \{ transform: translateX\(/)
    expect(phone).toMatch(/body\[data-float-state="hidden"\] \.m-float-dodge \{[^}]*pointer-events: none/)
  })
})

describe('W8 — trading-hours help text uses the business-type word', () => {
  it('retail says "online shop", café says "menu"', async () => {
    const { verticalCopy } = await import('@/lib/industry/vertical-copy')
    expect(verticalCopy('retail').tradingHoursShownOn).toBe('Shown on your online shop and booking pages')
    expect(verticalCopy(null).tradingHoursShownOn).not.toMatch(/menu/)
    expect(verticalCopy('cafe').tradingHoursShownOn).toMatch(/menu/)
  })
  it('the editor renders it and no longer hard-codes "menu"', () => {
    const ed = src('components/settings/TradingHoursEditor.tsx')
    expect(ed).toMatch(/\{vc\.tradingHoursShownOn\}, and used by Aria/)
    expect(ed).not.toMatch(/Shown on your menu/)
  })
})
