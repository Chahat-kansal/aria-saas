import { describe, it, expect } from 'vitest'
import { detectTillFlags, buildTillWatchCard, hoursVerdict, type TillWatchInput, type HoursRow } from './till-fraud-watch'
import { isReceipt } from '@/lib/aria/figure-receipt'

// SCAM-1 — till fraud watch. Melbourne in December is AEDT (UTC+11).
const TZ = 'Australia/Melbourne'
const HOURS: HoursRow[] = [
  { day_of_week: 0, open_time: null, close_time: null, is_closed: true },
  ...[1, 2, 3, 4, 5].map(d => ({ day_of_week: d, open_time: '09:00:00', close_time: '17:00:00', is_closed: false })),
  { day_of_week: 6, open_time: '10:00:00', close_time: '15:00:00', is_closed: false },
]
// Fri 18 Dec 2026 local → UTC = local − 11h
const at = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return new Date(Date.UTC(2026, 11, 18, h - 11, m)).toISOString()
}

function base(over: Partial<TillWatchInput> = {}): TillWatchInput {
  return {
    day: '2026-12-18', windowStart: at('00:00'), windowEnd: at('23:59'), windowLabel: '18 Dec 2026 AEDT',
    computedAt: '2026-12-19T09:00:00.000Z', tz: TZ,
    refunds: [], voids: [], auditRefunds: [], hours: HOURS, staffNames: {}, ...over,
  }
}
const refund = (id: string, time: string, amt: number, linked = true) => ({
  id, created_at: at(time), refunded: amt, original_sale_id: linked ? 'orig-' + id : null, parent_sale_id: null,
})

describe('hoursVerdict', () => {
  it('reads the venue clock, not UTC', () => {
    expect(hoursVerdict(at('10:00'), HOURS, TZ)).toBe('open')
    expect(hoursVerdict(at('08:30'), HOURS, TZ)).toBe('before_open')
    expect(hoursVerdict(at('17:20'), HOURS, TZ)).toBe('soon_after_close')
    expect(hoursVerdict(at('21:00'), HOURS, TZ)).toBe('after_close')
  })
  it('a closed day is closed; no hours is unknown, never open', () => {
    const sun = new Date(Date.UTC(2026, 11, 20, 1, 0)).toISOString() // Sun 12:00 local
    expect(hoursVerdict(sun, HOURS, TZ)).toBe('closed_day')
    expect(hoursVerdict(at('10:00'), [], TZ)).toBe('unknown')
  })
  it('handles trading past midnight', () => {
    // MS-MONEY: the small hours are judged by the night before, so the fixture has both nights. It had one row, and 1 am Friday was read from Friday's own hours.
    const late: HoursRow[] = [4, 5].map(d => ({ day_of_week: d, open_time: '18:00', close_time: '02:00', is_closed: false }))
    expect(hoursVerdict(at('23:00'), late, TZ)).toBe('open')
    expect(hoursVerdict(at('01:00'), late, TZ)).toBe('open')
    expect(hoursVerdict(at('02:30'), late, TZ)).toBe('soon_after_close')
    expect(hoursVerdict(at('04:00'), late, TZ)).toBe('before_open')
    expect(hoursVerdict(at('01:00'), [{ ...late[0], close_time: null, open_time: null, is_closed: true }, late[1]], TZ)).toBe('before_open') // shut the night before
  })
})

describe('detectTillFlags', () => {
  it('a clean day raises nothing, but card testing is still reported as cannot_check', () => {
    const r = detectTillFlags(base({ refunds: [refund('a', '11:00', 5)], auditRefunds: [{ staff_key: 's1' }] }))
    expect(r.flags).toEqual([])
    expect(r.cannot_check.map(c => c.check)).toContain('card_testing')
    expect(buildTillWatchCard('2026-12-18', r)).toBeNull()
  })

  it('flags a refund with no original sale, with money and count receipts', () => {
    const r = detectTillFlags(base({ refunds: [refund('a', '11:00', 42.5, false), refund('b', '12:00', 3)], auditRefunds: [{ staff_key: 's1' }, { staff_key: 's2' }] }))
    const f = r.flags.find(x => x.kind === 'refund_no_original')!
    expect(f.count).toBe(1)
    expect(f.amount).toBe(42.5)
    expect(f.refs).toEqual(['a'])
    expect(isReceipt(f.receipts.count)).toBe(true)
    expect(isReceipt(f.receipts.amount)).toBe(true)
    expect(f.receipts.amount!.window).toBe('18 Dec 2026 AEDT')
  })

  it('a refund linked by parent_sale_id is not orphaned', () => {
    const r = detectTillFlags(base({ refunds: [{ ...refund('a', '11:00', 9, false), parent_sale_id: 'p' }] }))
    expect(r.flags.find(x => x.kind === 'refund_no_original')).toBeUndefined()
  })

  it('flags refunds outside trading hours and counts the ones soon after close', () => {
    const r = detectTillFlags(base({ refunds: [refund('a', '17:10', 10), refund('b', '22:00', 20), refund('c', '12:00', 5)] }))
    const f = r.flags.find(x => x.kind === 'refund_outside_hours')!
    expect(f.count).toBe(2)
    expect(f.amount).toBe(30)
    expect(f.detail).toContain('1 within 60 min of closing')
  })

  it('no trading hours → cannot_check, not a clean pass', () => {
    const r = detectTillFlags(base({ hours: [], refunds: [refund('a', '22:00', 10)] }))
    expect(r.flags.find(x => x.kind === 'refund_outside_hours')).toBeUndefined()
    expect(r.cannot_check.map(c => c.check)).toContain('refund_outside_hours')
  })

  it('flags one person doing most refunds, by name, only past both thresholds', () => {
    const audit = (keys: string[]) => keys.map(k => ({ staff_key: k }))
    const r1 = detectTillFlags(base({ auditRefunds: audit(['s1', 's1', 's1', 's2']), staffNames: { s1: 'Sam' } }))
    const f = r1.flags.find(x => x.kind === 'refund_concentration')!
    expect(f.headline).toBe('Sam rang up 3 of 4 refunds')
    expect(f.amount).toBeNull()
    // 3 of 6 = 50% → below share threshold
    const r2 = detectTillFlags(base({ auditRefunds: audit(['s1', 's1', 's1', 's2', 's3', 's4']) }))
    expect(r2.flags.find(x => x.kind === 'refund_concentration')).toBeUndefined()
    // 2 of 2 = 100% but below count threshold
    const r3 = detectTillFlags(base({ auditRefunds: audit(['s1', 's1']) }))
    expect(r3.flags.find(x => x.kind === 'refund_concentration')).toBeUndefined()
  })

  it('refunds with no audit row say who-did-it is unknown', () => {
    const r = detectTillFlags(base({ refunds: [refund('a', '11:00', 5), refund('b', '11:30', 5)] }))
    expect(r.cannot_check.find(c => c.check === 'refund_staff')?.reason).toContain('2 of 2')
  })

  it('flags a void only when money was already taken', () => {
    const r = detectTillFlags(base({ voids: [
      { id: 'v1', sale_number: '1042', voided_at: at('13:00'), paid_cents: 1800 },
      { id: 'v2', sale_number: '1043', voided_at: at('13:05'), paid_cents: 0 },
    ] }))
    const f = r.flags.find(x => x.kind === 'void_after_payment')!
    expect(f.count).toBe(1)
    expect(f.amount).toBe(18)
    expect(f.refs).toEqual(['v1'])
  })
})

describe('buildTillWatchCard', () => {
  it('is urgent for money-out patterns, says it changed nothing, and carries the day for dedupe', () => {
    const r = detectTillFlags(base({ refunds: [refund('a', '11:00', 5, false)] }))
    const c = buildTillWatchCard('2026-12-18', r)!
    expect(c.priority).toBe('urgent')
    expect(c.payload.day).toBe('2026-12-18')
    expect(c.payload.watch_only).toBe(true)
    expect(c.aria_reason).toContain('not an accusation')
    expect(c.aria_reason).not.toMatch(/undefined|NaN|null/)
  })
  it('is important (not urgent) when only hours or concentration are flagged', () => {
    const r = detectTillFlags(base({ refunds: [refund('a', '22:00', 5)] }))
    expect(buildTillWatchCard('2026-12-18', r)!.priority).toBe('important')
  })
})
