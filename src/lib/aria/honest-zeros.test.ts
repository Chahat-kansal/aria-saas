import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * FIX-HONESTY-1 Phase 9 — minor wrong statements from the phone audit: a measured-looking 0 where
 * nothing was measured, a wrong currency, a promise nothing keeps. Source rail (comments stripped).
 */
const root = join(__dirname, '..', '..', '..')
const code = (p: string) => readFileSync(join(root, p), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('no invented zeros, currencies or promises', () => {
  // AI usage "A$" → "US$" was ALSO found by FIX-SAFETY-1 P5 (ad4c0df, already on main), so this branch
  // leaves that file alone to merge cleanly; no assertion here so the rail does not depend on which
  // formatter that fix chose.
  it('competitor brief does not promise monitoring that has not been set up', () => {
    expect(code('src/app/api/aria/competitive-brief/route.ts')).not.toMatch(/start monitoring tomorrow/)
  })
  it('zero-data figures render as —', () => {
    expect(code('src/app/dashboard/reviews/page.tsx')).toMatch(/analytics\.total > 0 \? `\$\{analytics\.response_rate\}%` : '—'/)
    // TEAM-5 — the wage share is said once, in "Needs you", and only when there is one.
    expect(code('src/components/staff/NeedsYou.tsx')).toMatch(/l\.pct !== null \?/)
    expect(code('src/app/dashboard/in-store/page.tsx')).toMatch(/conversations > 0 \?/)
    expect(code('src/app/dashboard/dynamic-pricing/page.tsx')).toMatch(/pending\.length > 0 \? 'A\$' \+ totalGain/)
  })
  it('the marketer no longer claims to be grounded in stock it may not have', () => {
    expect(code('src/app/dashboard/community/marketer/page.tsx')).not.toMatch(/Grounded in your real stock/)
  })
})
