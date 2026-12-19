import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))

import { quarterForYmd, getCurrentQuarter } from './bas-agent'

/**
 * FIX-HONESTY-1 — the BAS "Current Quarter" tab showed Q4 FY2026 (1 Apr – 30 Jun 2026) on
 * 20 Dec 2026. Cause: `const FY = 2026` was hard-coded and the no-match fallback was Q4. These
 * tests pin the quarter to the VENUE's local calendar date, across every boundary and FY rollover.
 */
const ymd = (d: Date) => d.toISOString().slice(0, 10)

describe('quarterForYmd — the ATO quarter for a local calendar date', () => {
  it('20 Dec 2026 is Q2 FY2027 (Oct–Dec 2026), due 28 Feb 2027 — the live bug', () => {
    const q = quarterForYmd('2026-12-20')
    expect(q.quarter).toBe('Q2 FY2027')
    expect(ymd(q.period_start)).toBe('2026-10-01')
    expect(ymd(q.period_end)).toBe('2026-12-31')
    expect(ymd(q.due_date)).toBe('2027-02-28')
  })
  it.each([
    ['2026-07-01', 'Q1 FY2027', '2026-07-01', '2026-09-30', '2026-10-28'],
    ['2026-09-30', 'Q1 FY2027', '2026-07-01', '2026-09-30', '2026-10-28'],
    ['2027-01-01', 'Q3 FY2027', '2027-01-01', '2027-03-31', '2027-04-28'],
    ['2027-06-30', 'Q4 FY2027', '2027-04-01', '2027-06-30', '2027-07-28'],
    ['2031-11-05', 'Q2 FY2032', '2031-10-01', '2031-12-31', '2032-02-28'],
  ])('%s → %s', (day, label, start, end, due) => {
    const q = quarterForYmd(day)
    expect(q.quarter).toBe(label)
    expect(ymd(q.period_start)).toBe(start)
    expect(ymd(q.period_end)).toBe(end)
    expect(ymd(q.due_date)).toBe(due)
  })
})

describe('getCurrentQuarter — reads the venue clock, not UTC', () => {
  it('8am 1 Oct in Melbourne (still 30 Sep in UTC) is already Q2', () => {
    // 2026-09-30T22:00Z = 2026-10-01 08:00 AEST (DST starts 4 Oct 2026)
    expect(getCurrentQuarter(new Date('2026-09-30T22:00:00Z'), 'Australia/Melbourne').quarter).toBe('Q2 FY2027')
  })
  it('the same instant in Perth (UTC+8, 06:00 on 1 Oct) is also Q2; at 15:00Z on 30 Sep Perth is still Q1', () => {
    expect(getCurrentQuarter(new Date('2026-09-30T22:00:00Z'), 'Australia/Perth').quarter).toBe('Q2 FY2027')
    expect(getCurrentQuarter(new Date('2026-09-30T15:00:00Z'), 'Australia/Perth').quarter).toBe('Q1 FY2027')
  })
})
