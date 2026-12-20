import { describe, it, expect } from 'vitest'
import { priceRoster, type DraftShift } from './roster-price'
import { buildRosterEditLedgerRow, snapshotOf } from './roster-price-ledger'
import type { AwardContext } from './roster'

const shift = (id: string, staff: string, date: string, start: string, end: string): DraftShift => ({
  id, staff_member_id: staff, staff_name: staff, start_time: date + 'T' + start + ':00', end_time: date + 'T' + end + ':00', break_minutes: 0,
})
const before = [shift('a', 'ann', '2027-01-07', '06:00', '16:00'), shift('b', 'ben', '2027-01-07', '09:00', '15:00')]
const after = [shift('a', 'ann', '2027-01-07', '06:00', '14:00'), shift('b', 'ben', '2027-01-07', '09:00', '15:00')]
// FIX-MONEY-1 P8 — pinned to a VIC retail full-time context (the engine otherwise pays the higher
// candidate award/column and flags it) and b moved from $25 to $28/h, above the $27.81 retail minimum.
const RETAIL: AwardContext = { award: 'retail', state: 'VIC', awards: ['retail'] }
const ALL_FT = new Proxy({} as Record<string, string | null>, { get: () => 'full_time' })
const rates = { a: 3000, b: 2800 }
const snap = (s: DraftShift[], r: Record<string, number | null> = rates) => snapshotOf(s, priceRoster(s, [], r, [], RETAIL, ALL_FT))
const base = { business_id: 'biz', week_start: '2027-01-04', shown_at: '2027-01-03T22:00:00.000Z', trigger: 'save' as const, now: '2027-01-03T23:00:00.000Z' }

describe('MB1 P5 overtime-avoided ledger hook', () => {
  it('edit after the card → one executed audit row carrying before and after cost', () => {
    const row = buildRosterEditLedgerRow({ ...base, before: snap(before), after: snap(after) })!
    expect(row).not.toBeNull()
    expect(row.status).toBe('executed')
    expect(row.domain).toBe('people')
    expect(row.priority).toBe('routine')
    const v20 = (row.action_data as { v20: { before: Record<string, unknown>; after: Record<string, unknown> } }).v20
    expect(v20.before.cost_cents).toBe(33000 + 16800)
    expect(v20.before.overtime_hours).toBe(2)
    expect(v20.after.cost_cents).toBe(24000 + 16800)
    expect(v20.after.overtime_hours).toBe(0)
    expect(v20.before).not.toHaveProperty('fingerprint')
  })

  it('no savings figure anywhere on the row (MB18 owns that)', () => {
    const row = buildRosterEditLedgerRow({ ...base, before: snap(before), after: snap(after) })!
    const text = JSON.stringify(row)
    expect(text).not.toMatch(/saving|saved \$|delta|avoided/i)
    expect(String(row.title) + String(row.description)).not.toMatch(/\$/)
    expect(row).not.toHaveProperty('amount_cents')
    expect(row).not.toHaveProperty('estimated_impact')
  })

  it('unchanged draft → no row', () => {
    const reordered = [before[1], before[0]]
    expect(buildRosterEditLedgerRow({ ...base, before: snap(before), after: snap(reordered) })).toBeNull()
  })

  it('unknown cost is stored as null, never 0', () => {
    const row = buildRosterEditLedgerRow({ ...base, before: snap(before, { a: null, b: 2500 }), after: snap(after, { a: null, b: 2500 }) })!
    const v20 = (row.action_data as { v20: { before: Record<string, unknown> } }).v20
    expect(v20.before.cost_cents).toBeNull()
    expect(v20.before.unknown_rate_shifts).toBe(1)
  })
})
