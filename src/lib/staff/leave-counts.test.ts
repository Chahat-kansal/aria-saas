import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { leaveCounts, leaveShown } from './leave-counts'

const row = (staff_id: string, status: string, start_date: string, end_date: string, days_taken: number | null = 1) => ({ staff_id, status, start_date, end_date, days_taken })
const rows = [
  row('sione', 'approved', '2026-12-25', '2026-12-27', 3), row('sione', 'approved', '2026-12-26', '2026-12-26', 1), row('mei', 'pending', '2027-01-04', '2027-01-08', 4),
  row('bo', 'approved', '2026-11-28', '2026-12-02', 5), row('kit', 'declined', '2026-12-26', '2026-12-26'), row('al', 'approved', '2027-01-10', '2027-01-12', 3), row('tom', 'approved', '2025-12-01', '2025-12-02', 2),
]
describe('the figures on the Leave page', () => {
  it('counts approved leave that covers today, once a person, whatever the list below is showing', () => {
    expect(leaveCounts(rows, '2026-12-26')).toEqual({ pending: 1, approvedThisMonth: 3, daysThisYear: 9, awayToday: 1 })
  })
  it('the first and the last day are days away; the day after is not', () => {
    const one = [row('a', 'approved', '2026-12-25', '2026-12-27')]
    expect(['2026-12-24', '2026-12-25', '2026-12-27', '2026-12-28'].map(d => leaveCounts(one, d).awayToday)).toEqual([0, 1, 1, 0])
  })
  it('the filter is for the list only', () => { expect(leaveShown(rows, 'pending')).toHaveLength(1); expect(leaveShown(rows, 'all')).toHaveLength(7) })
  it('the page reads every request, not the ones of the filter', () => {
    const page = readFileSync('src/app/dashboard/staff/leave/page.tsx', 'utf8'); expect(page).toContain('/api/staff/leave?status=all'); expect(page).not.toMatch(/staff\/leave\?status=\$\{/); expect(page).toContain('leaveCounts(leave, todayStr)')
  })
})
