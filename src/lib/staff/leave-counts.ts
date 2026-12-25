/**
 * TEAM-7 — the four figures at the top of the Leave page. They were counted from the list on screen, and the list only held the requests of the
 * filter that was picked ("pending" to begin with), so approved leave was always 0 there. They are counted from every request instead, on the
 * venue's own date. Pure and client-safe.
 */
export interface LeaveRow { staff_id: string; status: string; start_date: string; end_date: string; days_taken: number | null }

/** `today` is the venue's date, YYYY-MM-DD. */
export function leaveCounts(rows: LeaveRow[], today: string) {
  const ok = rows.filter(l => l.status === 'approved'), month = today.slice(0, 7), year = today.slice(0, 4)
  return {
    pending: rows.filter(l => l.status === 'pending').length,
    /** Approved leave with at least one day in this month. */ approvedThisMonth: ok.filter(l => l.start_date.slice(0, 7) <= month && l.end_date.slice(0, 7) >= month).length,
    /** Days of approved leave that began this year and has begun: leave still to come is not taken yet. */ daysThisYear: ok.filter(l => l.start_date.slice(0, 4) === year && l.start_date.slice(0, 10) <= today).reduce((n, l) => n + (Number(l.days_taken) || 0), 0),
    /** People, not requests. */ awayToday: new Set(ok.filter(l => l.start_date.slice(0, 10) <= today && l.end_date.slice(0, 10) >= today).map(l => l.staff_id)).size,
  }
}
export const leaveShown = <T extends { status: string }>(rows: T[], filter: string): T[] => (filter === 'all' ? rows : rows.filter(l => l.status === filter))
