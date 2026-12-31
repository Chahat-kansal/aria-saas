/** M16 — the list says what the code does, and the owner's words say only what is switched on. */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AUTO_DECISIONS, policyWords, type InUse, type SwitchKey } from './auto-decisions'
const state = (...on: SwitchKey[]): InUse => ({ on: Object.fromEntries(AUTO_DECISIONS.map(d => [d.key, on.includes(d.key)])) as InUse['on'] })

describe('what Aria decides about people', () => {
  it('each entry points at code and a page that exist', () => { for (const d of AUTO_DECISIONS) { expect(existsSync(d.file), d.file).toBe(true); expect(existsSync(`src/app${d.href}/page.tsx`), d.href).toBe(true) } })
  it('a new automatic switch cannot appear without someone deciding whether it belongs here', () => {
    const keys = (f: string) => [...readFileSync(f, 'utf8').matchAll(/^\s+(\w*auto\w*|block_\w+|publish)\??: /gm)].map(m => m[1])
    expect([...new Set([...keys('src/lib/staff/team-rules.ts'), ...keys('src/lib/staff/early-pay.ts'), ...keys('src/lib/staff/auto-roster.ts')])].sort())
      .toEqual(['auto_approve', 'block_lapsed', 'block_over_38', 'block_rest', 'block_training', 'publish', 'swap_auto', 'swap_auto_max_cents', 'timesheet_auto_approve'])
  })
  it('says nothing when nothing is on, and only what is on when something is', () => {
    expect(policyWords(state(), 'Sip', null)).toBe('')
    const w = policyWords(state('timesheets', 'loyalty'), 'Sip', 'hi@sip.test')
    expect(w).toContain('makes these decisions by itself, following rules we set:\n- approving a staff timesheet'); expect(w).toContain('and a person decides:\n- flagging unusual activity')
    expect(w).toContain('ask for a person to look at it again: hi@sip.test.'); expect(w).not.toMatch(/swap|applicant|undefined|null/)
    expect(w).toContain('it uses rostered shifts, clock-in and clock-out times, breaks, points earned and used, referrals and contact details')
  })
  it('hiring still never scores or turns anyone down, which is what the page says', () => { const s = readFileSync('src/lib/staff/hiring-store.ts', 'utf8'); expect(s).toContain('You never rate, score, rank, compare, recommend'); expect(readFileSync('src/lib/loyalty/fraud.ts', 'utf8')).toContain('does not block redemption') })
})
