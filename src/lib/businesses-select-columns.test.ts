import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * FIX-COLUMNS-1 (20 Dec 2026). `businesses` has lat, lng and business_state — NOT latitude,
 * longitude or state (read live from information_schema). Three readers selected the missing names,
 * so PostgREST errored: the daily briefing returned 404 to every owner, the labour agent never ran,
 * and first-insight always returned null. They now alias the real columns. This rail fails if a
 * bare missing name comes back in these files.
 */
const FILES = [
  'src/app/api/aria/daily-briefing/route.ts',
  'src/lib/agents/labour-optimisation-agent.ts',
  'src/app/api/aria/first-insight/route.ts',
]
const BARE_MISSING = /from\('businesses'\)[\s\S]{0,40}\.select\('[^']*\b(?<!:)(latitude|longitude|state)\b(?!:)[^']*'\)/

describe('businesses selects use real column names', () => {
  for (const f of FILES) {
    it(f, () => {
      const src = readFileSync(f, 'utf8')
      const m = src.match(/\.select\('[^']*'\)/g) ?? []
      for (const sel of m) {
        for (const bad of ['latitude', 'longitude', 'state']) {
          const tokens = sel.slice(9, -2).split(',').map(t => t.trim())
          expect(tokens.includes(bad), `${f}: bare '${bad}' in ${sel}`).toBe(false)
        }
      }
      expect(BARE_MISSING.test(src)).toBe(false)
    })
  }
})
