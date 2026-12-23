import { describe, it, expect } from 'vitest'
import type { DraftShift } from './roster-price'
import { isUnavailable, rankCover as rankCoverAny, type CoverStaff, type LeaveRow } from './roster-cover'
import type { AwardContext } from './roster'

// FIX-MONEY-1 P8 — pricing is the verified-award engine (never below the award; the higher column when
// employment type is unknown). These tests are about RANKING, so they pin a VIC retail business with
// everyone full-time, and fixture rates moved up by $10/h so none sits under the $27.81 retail minimum
// (where every candidate would be floored to the same price and the cost ordering would vanish).
const RETAIL: AwardContext = { award: 'retail', state: 'VIC', awards: ['retail'] }
const ALL_FT = new Proxy({} as Record<string, string | null>, { get: () => 'full_time' })
const rankCover = (...a: Parameters<typeof rankCoverAny>) => rankCoverAny(a[0], a[1], a[2], a[3], a[4], a[5], RETAIL, ALL_FT)

const shift = (id: string, staff: string, date: string, start: string, end: string, role: string | null = null): DraftShift => ({
  id, staff_member_id: staff, staff_name: staff.toUpperCase(), start_time: date + 'T' + start + ':00', end_time: date + 'T' + end + ':00', break_minutes: 0, role,
})
const TUE = '2027-01-05'
const staff: CoverStaff[] = [
  { id: 'ann', name: 'Ann', skills: ['Barista'] },
  { id: 'ben', name: 'Ben', skills: ['Barista'] },
  { id: 'cat', name: 'Cat', skills: [] },
  { id: 'dan', name: 'Dan', skills: ['barista'] },
  { id: 'eve', name: 'Eve', skills: ['Barista'] },
]
const sick: LeaveRow[] = [{ staff_id: 'ann', start_date: TUE, end_date: TUE, leave_type: 'sick', status: 'approved' }]

describe('MB1 P4 sick-cover ranker', () => {
  const draft = [
    shift('s1', 'ann', TUE, '07:00', '13:00', 'Barista'),
    shift('s2', 'ben', TUE, '12:00', '18:00', 'Barista'),   // overlaps s1 → excluded
    shift('s3', 'eve', '2027-01-06', '07:00', '15:00'),     // 8h this week
  ]
  const rates = { 'cat|s1': 3400, 'dan|s1': 3800, 'eve|s1': 3600 }

  it('fixture leave → ranked list: skill first, then cost, clashes and unavailable excluded', () => {
    const [need] = rankCover(draft, sick, staff, [{ staff_member_id: 'dan', day_of_week: 2, specific_date: null, unavailable_from: '06:00', unavailable_until: '09:00' }], rates, { [TUE]: 1800 })
    expect(need.shift_id).toBe('s1')
    expect(need.absent_name).toBe('ANN')
    expect(need.forecast_sales).toBe(1800)
    // ben clashes, dan unavailable 06–09; eve (skill, $216) ahead of cat (no skill, cheaper)
    expect(need.candidates.map(c => c.staff_member_id)).toEqual(['eve', 'cat'])
    expect(need.candidates[0].cost_cents).toBe(6 * 3600)
    expect(need.candidates[0].hours_this_week).toBe(8)
    expect(need.knock_on).toBeNull()
  })

  it('cost breaks ties between equally skilled; unknown cost ranks last, never as $0', () => {
    const [need] = rankCover([shift('s1', 'ann', TUE, '07:00', '13:00', 'Barista')], sick, staff, [], { 'ben|s1': 4000, 'dan|s1': 3500, 'eve|s1': null }, {})
    expect(need.candidates.map(c => c.staff_member_id)).toEqual(['dan', 'ben', 'eve'])
    expect(need.candidates[2].cost_cents).toBeNull()
    expect(need.forecast_sales).toBeNull()
  })

  it('nobody fits → knock-on note, unsized, and no candidates', () => {
    const everyoneOut = staff.map(s => ({ staff_member_id: s.id, day_of_week: null, specific_date: TUE, unavailable_from: null, unavailable_until: null }))
    const [need] = rankCover([shift('s1', 'ann', TUE, '07:00', '13:00')], sick, staff, everyoneOut, {}, {})
    expect(need.candidates).toEqual([])
    expect(need.knock_on).toContain('prep and ordering for ' + TUE)
    expect(need.knock_on).not.toMatch(/\$|\d+ (litres|units|cases)/)
  })

  it('no leave → no cover needs', () => {
    expect(rankCover(draft, [], staff, [], rates, {})).toEqual([])
  })

  it('partial unavailability only excludes when it overlaps the shift', () => {
    const rows = [{ staff_member_id: 'x', day_of_week: 2, specific_date: null, unavailable_from: '14:00:00', unavailable_until: '18:00:00' }]
    expect(isUnavailable(rows, 'x', TUE, '07:00', '13:00')).toBe(false)
    expect(isUnavailable(rows, 'x', TUE, '12:00', '15:00')).toBe(true)
  })
})

describe('MB1 P4 card section', () => {
  it('render check: ranked cover and the knock-on show, with the no-contact line', async () => {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { priceRoster } = await import('./roster-price')
    const { buildPriceCard } = await import('./roster-price-card')
    const { RosterPriceCardView } = await import('@/components/staff/roster-price-card-view')
    const draft = [shift('s1', 'ann', TUE, '07:00', '13:00', 'Barista'), shift('s9', 'ann', '2027-01-07', '07:00', '13:00')]
    const leave: LeaveRow[] = [{ staff_id: 'ann', start_date: TUE, end_date: '2027-01-07', leave_type: 'sick_leave', status: 'pending' }]
    const nobodyThu = staff.map(s => ({ staff_member_id: s.id, day_of_week: null, specific_date: '2027-01-07', unavailable_from: null, unavailable_until: null }))
    const card = buildPriceCard(priceRoster(draft, [], {}), '2027-01-04', '2027-01-03T23:00:00.000Z')
    card.cover = rankCover(draft, leave, staff, nobodyThu, { 'ben|s1': 3500 }, {})
    const html = renderToStaticMarkup(createElement(RosterPriceCardView, { card }))
    expect(html).toContain('Cover needed: 2 shifts land on leave')
    expect(html).toContain('away sick (pending)')   // TEAM-2: the roster says someone is away, never the kind of leave
    expect(html).toContain('1. Ben ($210.00')
    expect(html).toContain('forecast sales unknown')
    expect(html).toContain('may need to come down')
    expect(html).toContain('Aria has not contacted anyone')
    expect(html).not.toMatch(/undefined|NaN|\[object/)
  })
})
