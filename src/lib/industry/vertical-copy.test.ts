import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import { copyVertical, verticalCopy } from './vertical-copy'

// FIX-ROUND-4B Phase 2 — phone audit rows 34, 35, 51, 53, N19, T10: a retail shop was shown café words.
//
// MUTATION CHECKS (recorded in docs/aria/RUN-FIX-ROUND-4B.md):
//  - make copyVertical return 'cafe' for a missing industry → "missing industry is retail" red
//  - put '10th coffee free — punch card tracker' back as a literal in custom-features → rail red

describe('copyVertical — effective business type', () => {
  it('missing industry is retail (same default as the dashboard)', () => {
    expect(copyVertical(null, null)).toBe('retail')
    expect(copyVertical(undefined)).toBe('retail')
  })
  it('retail subtypes stay retail', () => {
    for (const st of ['liquor', 'fashion', 'convenience', 'grocery']) expect(copyVertical('retail', st)).toBe('retail')
  })
  it('café and bakery read as café; restaurant as restaurant', () => {
    expect(copyVertical('cafe')).toBe('cafe')
    expect(copyVertical('bakery')).toBe('cafe')
    expect(copyVertical('restaurant')).toBe('restaurant')
  })
})

const CAFE_WORDS = /coffee|barista|flat white|latte|café|cafe|happy hour|recipe|\bmenu\b/i

describe('retail wording carries no café words', () => {
  const retail = verticalCopy('retail', 'liquor')
  for (const [key, text] of Object.entries(retail)) {
    it(`retail.${key}`, () => expect(text).not.toMatch(CAFE_WORDS))
  }
  it('café keeps its own wording (nothing a café saw before is lost)', () => {
    const cafe = verticalCopy('cafe')
    expect(cafe.punchCardExample).toBe('10th coffee free — punch card tracker')
    expect(cafe.kioskIdeasMetric).toBe('Recipes suggested')
    expect(cafe.orderingCatalogue).toBe('menu')
    expect(cafe.billablesTab).toBe('Services')
  })
})

// Rail: the audited owner pages route these strings through the helper — the café literals are gone.
const root = path.join(__dirname, '../../')
const RAIL: Array<[string, string[]]> = [
  ['app/dashboard/custom-features/page.tsx', ['10th coffee']],
  ['app/dashboard/in-store/page.tsx', ["'Recipes suggested'", "'Recipe suggestions'", 'recommendations, recipes']],
  ['app/dashboard/pos/online/page.tsx', ['Share your menu link']],
  ['app/dashboard/invoices/page.tsx', ['+ Add Service', 'No services yet', "'New Service'"]],
  ['components/dashboard/social/ContentCalendar.tsx', ['happy hour']],
  ['app/dashboard/social/page.tsx', ['#cafe #melbourne #coffee', 'Morning coffee call']],
  // The DEFAULT stamp_reward_text 'Free coffee' in both loyalty pages is stored data that reaches
  // customers — changing it is message wording, PARKED (see RUN-FIX-ROUND-4B.md). Only the
  // placeholder is routed here.
  ['app/dashboard/loyalty/page.tsx', ['e.g. Free coffee']],
  ['app/dashboard/pos/loyalty/page.tsx', ['e.g. Free coffee']],
  ['components/dashboard/LoyaltyExtensions.tsx', ['Free coffee', 'e.g. Coffee']],
  ['app/dashboard/website-chat/page.tsx', ['Oat flat white']],
  ['app/dashboard/reels/page.tsx', ['picks up a flat white']],
  ['app/dashboard/studio/page.tsx', ['barista pouring latte art']],
  ['app/dashboard/community/profile/page.tsx', ['single-origin coffee']],
  ['app/dashboard/delivery/page.tsx', ['Sip Café Brunswick']],
  ['app/dashboard/staff/training/page.tsx', ['"barista, manager"']],
]

describe('rail — audited owner pages use the vertical-copy helper', () => {
  for (const [file, literals] of RAIL) {
    it(file, () => {
      const src = readFileSync(path.join(root, file), 'utf8')
      expect(src).toContain('useVerticalCopy()')
      for (const lit of literals) expect(src).not.toContain(lit)
    })
  }
})
