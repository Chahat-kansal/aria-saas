import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * FIX-HONESTY-1 — wrong statements on Settings pages (phone audit, 20 Dec 2026). Source rail, comments
 * stripped (the fixes quote the old copy). The schedule label itself is behaviour-tested in
 * lib/cron/describe-schedule.test.ts.
 */
const root = join(__dirname, '..', '..', '..')
const code = (p: string) => readFileSync(join(root, p), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('Settings tell the truth', () => {
  it('the audit log no longer cites the migration-agents code of conduct', () => {
    expect(code('src/app/dashboard/settings/audit-log/page.tsx')).not.toMatch(/MARA/)
  })
  it('the weekly report schedule is not raw cron with a hard-coded zone label', () => {
    const src = code('src/app/dashboard/settings/reports/page.tsx')
    expect(src).not.toMatch(/Cron:/)
    expect(src).not.toMatch(/10 PM AEST/)
    expect(src).toMatch(/describeUtcCron\(WEEKLY_REPORT_UTC_CRON/)
  })
  it('settings example values read as examples ("e.g."), not as saved details', () => {
    const src = code('src/app/dashboard/settings/page.tsx')
    for (const raw of ['"12 345 678 901"', '"03 9000 0000"', '"123 Collins St, Melbourne VIC 3000"', '"ChIJN1t_tDeuEmsRUsoyG83frY4"']) {
      expect(src.includes('placeholder=' + raw), raw).toBe(false)
    }
    expect(src).toMatch(/input::placeholder/)
  })
})
