import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

// FIX-ROUND-3B Phase 5 — guards for the visual rows of the phone audit second pass. Source-level
// (no browser in CI); each assertion names the row it protects.
//
// MUTATION CHECKS: restore `color: C.dark` on the Invoices <h1> → row 53 red; lower-case
// "community stats" → row 36 red; drop `m-example-ph` from the SEO URL input → row 55 red.

const read = (p: string) => readFileSync(path.join(__dirname, '../../', p), 'utf8')

describe('phone audit second pass — visual rows', () => {
  it('row 53: no Invoices text drawn in forest green (#2D5240) on the dark surface', () => {
    const inv = read('app/dashboard/invoices/page.tsx')
    expect(inv).not.toMatch(/color: C\.dark\b/)
    expect(inv).toMatch(/<h1 style=\{\{[^}]*color: C\.text \}\}>Invoices<\/h1>/)
  })

  it('row 36: Community analytics headings are sentence case', () => {
    const ca = read('app/dashboard/community/CommunityAnalytics.tsx')
    // Headings without text-transform must start with a capital letter.
    for (const h of ['Community stats', 'Follower growth', 'Top posts this week', 'Best times to post']) {
      expect(ca).toContain('>' + h + '<')
    }
    expect(ca).not.toMatch(/>(community stats|follower growth|top posts this week|best times to post)</)
  })

  it('row 55: the SEO URL example is styled as an example, not data', () => {
    const seo = read('app/dashboard/seo/page.tsx')
    expect(seo).not.toContain('yourcafe')
    expect(seo).toMatch(/placeholder="e\.g\. [^"]+"\s+className="m-example-ph"/)
    expect(read('app/globals.css')).toMatch(/\.m-example-ph::placeholder \{[^}]*font-style: italic/)
  })

  // Phase 7. MUTATION: remove the {' '} after the "Aria:" label → red.
  it('N16: the insight strip has a real space after "Aria:"', () => {
    const bar = read('components/aria/AriaAwarenessBar.tsx')
    expect(bar).toMatch(/>Aria:<\/span>\{' '\}/)
  })

  // Phase 7. MUTATION: drop min-w-0 max-w-full from the profile sign-out group → red.
  it('row 30: the profile sign-out group can wrap inside a phone width', () => {
    // FIX-ROUND-4B — the third pass still saw it clipped; the group now also takes its own full-width row on a
    // phone (`w-full sm:w-auto`). The wrap classes this test guarded are all still there; the assertion grew.
    expect(read('app/profile/page.tsx')).toContain('className="flex items-center flex-wrap gap-2 min-w-0 max-w-full w-full sm:w-auto"')
  })

  it('row 44: Studio hero has a compact phone layout hook', () => {
    const st = read('app/dashboard/studio/page.tsx')
    expect(st).toContain('className="ars-hero"')
    expect(st).toMatch(/@media \(max-width:640px\)\{[\s\S]*\.ars \.ars-hero\{padding:18px 16px 16px!important;\}/)
  })
})
