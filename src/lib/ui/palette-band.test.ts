import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

// FIX-ROUND-4B Phase 9 — phone audit N18 (two-tone band) and N20 / rows 63 (off-palette buttons).
// MUTATION CHECKS (RUN-FIX-ROUND-4B.md):
//  - delete the main:has(> [style*="var(--bg-base"]) rule → "main paints the base" red
//  - put '#8B5CF6' back on Competitors' Scan Area button → "named pages" red

const root = path.join(__dirname, '../../')
const read = (p: string) => readFileSync(path.join(root, p), 'utf8')

describe('no two-tone band under short pages', () => {
  const css = read('app/globals.css')
  it('the shell behind pages is a different colour (the cause)', () => {
    expect(read('components/dashboard/DashboardShell.tsx')).toContain('aria-shell flex h-screen bg-[#0f0f13]')
  })
  it('main paints the base background when its page does', () => {
    expect(css).toMatch(/\.aria-shell main#main-content:has\(> :is\(\[style\*="var\(--bg-base"\], \[class\*="bg-\[var\(--bg-base"\]\)\) \{\s*background: var\(--bg-base\);/)
  })
  it('the audited pages paint var(--bg-base) on their root (so the rule reaches them)', () => {
    for (const p of ['app/dashboard/xero/page.tsx', 'app/dashboard/competitors/page.tsx', 'app/dashboard/slow-day/page.tsx']) {
      expect(read(p)).toMatch(/minHeight: '100%', background: (C\.bg|'var\(--bg-base\)')/)
    }
    expect(read('app/dashboard/marketing/page.tsx')).toContain("background: 'var(--bg-base,#0F1A14)'")
  })
})

describe('named pages use design-system greens for buttons (N20, row 63)', () => {
  const OFF: Array<[string, string[]]> = [
    // Competitors: the only purple left is TYPE_COLORS (a data category legend, not a button) — that line is
    // removed before checking. (First version checked "background: '#8B5CF6'" only and a mutation that put the
    // purple back inside a ternary did NOT go red — strengthened, see run log.)
    ['app/dashboard/competitors/page.tsx', ['#8B5CF6']],
    ['app/dashboard/orders/page.tsx', ["violet: '#8B5CF6'", '#6D28D9']],
    ['app/dashboard/cash-flow/page.tsx', ["violet: '#8B5CF6'", 'rgba(139,92,246']],
    ['app/dashboard/reviews/page.tsx', [": '#4285F4', color: syncing"]],
    ['app/dashboard/xero/page.tsx', ['#1AB4D7']],
    ['app/pos/page.tsx', ['#006AFF', 'rgba(124,58,237', 'rgba(139,92,246']],
  ]
  for (const [file, bad] of OFF) {
    it(file, () => {
      const src = read(file).split('\n').filter(l => !l.startsWith('const TYPE_COLORS')).join('\n')
      for (const b of bad) expect(src).not.toContain(b)
    })
  }
})
