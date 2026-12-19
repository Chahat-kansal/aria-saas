import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import { isOpsAlert, OWNER_VISIBLE_ACTIONS_OR, OPS_ALERT_CATEGORIES } from './ops-alerts'

describe('isOpsAlert', () => {
  it('flags the wiring monitor rows the owner saw ("Briefing pipeline stalled…")', () => {
    expect(isOpsAlert({ category: 'system_health', source: 'cron:aria-health-monitor' })).toBe(true)
    expect(isOpsAlert({ category: 'system_health', source: null })).toBe(true)
    expect(isOpsAlert({ category: null, source: 'cron:aria-health-monitor' })).toBe(true)
  })
  it('keeps every owner-facing source/category seen in production', () => {
    for (const r of [
      { category: 'inventory', source: 'signal_engine' }, { category: 'sales', source: 'aria_intelligence:alert' },
      { category: 'customers', source: 'sprint_t_winback' }, { category: 'staff', source: 'workforce_brain' },
      { category: null, source: null },
    ]) expect(isOpsAlert(r)).toBe(false)
  })
})

describe('OWNER_VISIBLE_ACTIONS_OR', () => {
  it('keeps NULL categories explicitly and excludes every ops category', () => {
    expect(OWNER_VISIBLE_ACTIONS_OR).toBe('category.is.null,category.not.in.(system_health)')
    for (const c of OPS_ALERT_CATEGORIES) expect(OWNER_VISIBLE_ACTIONS_OR).toContain(c)
  })
})

// RAIL — every owner-facing read of pending/listed aria_actions must exclude ops alerts. These are
// the 8 query sites found by the MOBILE-CHECK-2 F2 sweep (`from('aria_actions')` reads with no
// category/source scope that feed an owner surface or Ask Aria's context). A new owner read should
// be added here.
const OWNER_READ_SITES: Array<[file: string, expectedUses: number]> = [
  ['src/lib/aria/ax-context.ts', 2],                    // Ask Aria "Awaiting you" notices + badge count
  ['src/app/api/aria/live-intelligence/route.ts', 1],
  ['src/app/api/aria/pending-insights/route.ts', 1],
  ['src/app/api/aria/actions/route.ts', 1],
  ['src/lib/aria/ask/business-context.ts', 1],          // Ask Aria answer context
  ['src/lib/aria/context.ts', 1],
  ['src/lib/aria/get-business-context.ts', 1],
]

describe('owner surfaces never read ops alerts (rail)', () => {
  for (const [file, n] of OWNER_READ_SITES) {
    it(`${file} applies OWNER_VISIBLE_ACTIONS_OR ${n}×`, () => {
      const src = readFileSync(path.resolve(__dirname, '../../..', file), 'utf8')
      const uses = src.match(/\.or\(OWNER_VISIBLE_ACTIONS_OR/g)?.length ?? 0
      expect(uses).toBe(n)
    })
  }
})
