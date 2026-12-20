import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { accountAgeDays, accountAgeFact, marketingEmptyVerdict, observedWindow } from './insight-window'

// FIX-ROUND-4A P1 (phone audit T1) — "No marketing has gone out in 60 days" on a 7-day-old account.
// Run with TZ unset-sensitive maths pinned: the venue calendar decides, not the server clock.

describe('observedWindow — min(account age, window)', () => {
  it('a 7-day-old account never gets a "Last 60 days" label', () => {
    const w = observedWindow(60, 7)
    expect(w.days).toBe(7)
    expect(w.full).toBe(false)
    expect(w.label).not.toMatch(/^Last 60/)
    expect(w.label).toContain('7 days since the account was opened')
    expect(w.label).toContain('not 60')
  })
  it('an account older than the window keeps the plain label', () => {
    expect(observedWindow(30, 45)).toEqual({ days: 30, full: true, label: 'Last 30 days' })
    expect(observedWindow(30, 30).full).toBe(true)
  })
  it('unknown age keeps the requested window (no invented age)', () => {
    expect(observedWindow(60, null).label).toBe('Last 60 days')
  })
  it('day 0 and day 1 read correctly', () => {
    expect(observedWindow(30, 0).label).toMatch(/^Today only/)
    expect(observedWindow(30, 1).label).toContain('1 day since')
  })
})

describe('accountAgeDays — venue calendar', () => {
  it('the audited business: created 13 Dec 04:40 UTC, audited 20 Dec 03:01 UTC → 7 days in Melbourne', () => {
    expect(accountAgeDays('2026-12-13T04:40:02Z', 'Australia/Melbourne', new Date('2026-12-20T03:01:00Z'))).toBe(7)
  })
  it('null / garbage → null, never 0', () => {
    expect(accountAgeDays(null)).toBeNull()
    expect(accountAgeDays('not a date')).toBeNull()
  })
  it('fact line names the age', () => {
    expect(accountAgeFact(7)).toContain('7 days ago')
    expect(accountAgeFact(null)).toBe('')
  })
})

describe('marketingEmptyVerdict', () => {
  it('0 campaigns + 0 customers → a plain statement with no invented history or urgency', () => {
    const v = marketingEmptyVerdict({ campaigns: 0, customers: 0, ageDays: 7 })!
    expect(v).toContain('7 days since the account opened')
    expect(v).not.toMatch(/60|revenue left|Christmas|every day/i)
  })
  it('anything to read → null (the model gets the data)', () => {
    expect(marketingEmptyVerdict({ campaigns: 1, customers: 0, ageDays: 7 })).toBeNull()
    expect(marketingEmptyVerdict({ campaigns: 0, customers: 3, ageDays: 7 })).toBeNull()
  })
})

describe('page-insight route — every fixed window goes through W() (sibling sweep, pinned)', () => {
  const src = readFileSync(join(process.cwd(), 'src/app/api/aria/page-insight/route.ts'), 'utf8')
  it('no context line starts with a hard-coded "Last 30d" / "Last 60d" / "last 30 days" window', () => {
    expect(src).not.toMatch(/`Last \d+d/)
    expect(src).not.toMatch(/from the last 30 days/)
    expect(src).not.toMatch(/based on last 30 days/)
    expect(src).not.toMatch(/`Last 30 days:/)
  })
  it('the account-age fact reaches the system prompt, and cash-flow divides by observed days', () => {
    expect(src).toContain('accountAgeFact(ageDays)')
    expect(src).toMatch(/rev \/ revDays/)
    expect(src).not.toMatch(/rev \/ 30;/)
  })
  it('marketing reads the real customer count and short-circuits on nothing to read', () => {
    expect(src).toContain('marketingEmptyVerdict({ campaigns: list.length, customers: customerCount ?? 0, ageDays })')
  })
})
