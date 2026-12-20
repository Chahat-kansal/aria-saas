// FIX-ROUND-3A Phase 1 — the shared slow-day threshold. Pins the phone-audit-2 N2 bug: a business
// with no sales was told "Slowest day Sun / Busiest day Sat".
process.env.TZ = 'UTC'
import { describe, it, expect } from 'vitest'
import { rankSlowDays, SLOW_DAY_MIN_SALES, SLOW_DAY_NOT_ENOUGH_DATA } from './slow-day-rank'

function sale(iso: string, amt: number) { return { created_at: iso, total_amount: amt } }

/** 4 weeks of sales, one per day, `perDow[dow]` dollars each (Melbourne mid-day = 02:00Z). */
function fourWeeks(perDow: number[]) {
  const out = []
  // 2026-11-01 is a Sunday in Melbourne.
  for (let i = 0; i < 28; i++) {
    const d = new Date(Date.UTC(2026, 10, 1, 2, 0, 0) + i * 86400000)
    out.push(sale(d.toISOString(), perDow[i % 7]))
  }
  return out
}

describe('rankSlowDays — honest threshold', () => {
  it('no sales → null (no invented slowest/busiest day)', () => {
    expect(rankSlowDays([])).toBeNull()
  })
  it('fewer than the minimum sales → null', () => {
    expect(rankSlowDays(fourWeeks([5, 6, 7, 8, 9, 10, 11]).slice(0, SLOW_DAY_MIN_SALES - 1))).toBeNull()
  })
  it('all-zero sales (a flat line) → null, not "Sunday is slowest"', () => {
    expect(rankSlowDays(fourWeeks([0, 0, 0, 0, 0, 0, 0]))).toBeNull()
  })
  it('real spread → the real slowest day', () => {
    const r = rankSlowDays(fourWeeks([50, 80, 20, 90, 100, 120, 150]))
    expect(r?.slowest.name).toBe('Tuesday')
    expect(r?.all[r.all.length - 1].name).toBe('Saturday')
    expect(r?.slowest.calendarDays).toBe(4)
  })
  it('buckets by the venue day, not the UTC day', () => {
    // 23:30Z Monday = 10:30 Tuesday in Melbourne (AEDT). All Tuesday sales are booked at that hour.
    const rows = []
    for (let w = 0; w < 4; w++) {
      for (let dow = 0; dow < 7; dow++) {
        // venue date 2026-11-01 (Sun) + w*7 + dow, 10:30 local = 23:30Z the previous UTC day
        const t = Date.UTC(2026, 10, 1 + w * 7 + dow, 0, 0, 0) - 30 * 60000
        rows.push(sale(new Date(t).toISOString(), dow === 2 ? 5 : 100))
      }
    }
    const r = rankSlowDays(rows, 'Australia/Melbourne')
    expect(r?.slowest.name).toBe('Tuesday')
  })
  it('the shared empty-state message names the real threshold', () => {
    expect(SLOW_DAY_NOT_ENOUGH_DATA).toContain(String(SLOW_DAY_MIN_SALES))
  })
})
