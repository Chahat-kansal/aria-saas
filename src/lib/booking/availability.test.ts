// EXTERNAL-1 — the times a guest is shown are the times the server will take.
import { beforeEach, describe, expect, it, vi } from 'vitest'
let db: Record<string, unknown[]>; let fail: string | null
vi.mock('@/lib/supabase-admin', () => {
  const from = (t: string) => {
    let rows = [...(db[t] ?? [])] as Record<string, unknown>[]
    const q: Record<string, unknown> = {}
    const chain = () => q
    q.select = chain; q.gte = chain; q.lt = chain; q.is = chain; q.order = chain; q.range = () => q; q.limit = chain
    q.eq = (k: string, v: unknown) => { rows = rows.filter(r => !(k in r) || r[k] === v); return q }
    q.neq = (k: string, v: unknown) => { rows = rows.filter(r => r[k] !== v); return q }
    const out = () => fail === t ? { data: null, error: { message: 'down' } } : { data: rows, error: null }
    q.maybeSingle = async () => ({ data: fail === t ? null : rows[0] ?? null, error: fail === t ? { message: 'down' } : null })
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve(out()).then(ok)
    return q
  }
  return { supabaseAdmin: { from } }
})
import { dayAvailability, tableFor } from './availability'

const table = (id: string, seats: number) => ({ id, seats, element_type: 'table', is_guest_selectable: true })
const NOON = new Date('2026-12-23T01:00:00Z') // Wed 12:00 in Melbourne
beforeEach(() => {
  fail = null
  db = {
    booking_availability: [0, 1, 2, 3, 4, 5, 6].map(d => ({ day_of_week: d, start_time: '09:00:00', end_time: '17:00:00', buffer_minutes: 0, is_available: true })),
    businesses: [{ booking_table_mode: 'auto', timezone: 'Australia/Melbourne' }], booking_services: [], bookings: [], pos_tables: [],
    business_hours: [{ day_of_week: 4, is_closed: true }, { day_of_week: 3, is_closed: false }],
  }
})
const day = async (date: string, o = {}) => { const d = await dayAvailability({ businessId: 'b', date, partySize: 2, at: NOON, ...o }); if (!d.ok) throw new Error(d.error); return d }

describe('dayAvailability', () => {
  it('today starts after now; yesterday has nothing', async () => {
    expect((await day('2026-12-23')).times[0].time).toBe('12:30')
    expect(await day('2026-12-22')).toMatchObject({ open: false, times: [] })
  })
  it('a day closed in trading hours takes no bookings', async () => expect(await day('2026-12-24')).toMatchObject({ open: false, times: [] }))
  it('a day with no trading-hours row still follows the booking hours', async () => expect((await day('2026-12-25')).open).toBe(true))
  it('offers nothing outside opening hours, on a step from when the shop opens', async () => {
    db.booking_availability = [{ day_of_week: 5, start_time: '07:00:00', end_time: '20:00:00', buffer_minutes: 0, is_available: true }]
    const span = async (open_time: string | null, close_time: string | null) => { db.business_hours = [{ day_of_week: 5, is_closed: false, open_time, close_time }]; const t = (await day('2026-12-25')).times; return [t[0].time, t[t.length - 1].time] }
    expect(await span('09:00:00', '17:00:00')).toEqual(['09:00', '16:00'])
    expect(await span('06:00:00', '22:00:00')).toEqual(['07:00', '19:00']) // shorter booking hours still count
    expect(await span('17:00:00', '01:00:00')).toEqual(['17:00', '19:00']) // closes after midnight
    expect(await span(null, null)).toEqual(['07:00', '19:00'])
    db.booking_availability = [{ day_of_week: 5, start_time: '17:00:00', end_time: '23:59:00', buffer_minutes: 0, is_available: true }]
    expect(await span('17:00:00', '02:00:00')).toEqual(['17:00', '23:30']) // the last start is before midnight, and finishes by closing
    expect(await span('17:00:00', '00:30:00')).toEqual(['17:00', '23:30'])
    expect(await span('09:00:00', '23:59:00')).toEqual(['17:00', '22:30']) // an ordinary late close is as it was
  })
  it('a taken time is not free, but does not block its own move', async () => {
    db.bookings = [{ id: 'k', booking_time: '14:00:00', duration_minutes: 60, table_id: null, status: 'confirmed' }]
    const at2 = async (o = {}) => (await day('2026-12-23', o)).times.find(t => t.time === '14:00')?.available
    expect(await at2()).toBe(false)
    expect(await at2({ ignoreBookingId: 'k' })).toBe(true)
  })
  it('a move keeps its table when free, else takes the smallest that fits', async () => {
    db.pos_tables = [table('big', 8), table('small', 2), table('mid', 4)]
    db.bookings = [{ id: 'x', booking_time: '14:00:00', duration_minutes: 60, table_id: 'small', status: 'confirmed' }]
    const d = await day('2026-12-23')
    expect([tableFor(d, '14:00', 'big'), tableFor(d, '14:00', 'small'), tableFor(d, '15:00', 'small')]).toEqual(['big', 'mid', 'small'])
  })
  it('a failed read is an error, never "every time is free"', async () => {
    fail = 'bookings'
    expect(await dayAvailability({ businessId: 'b', date: '2026-12-23', partySize: 2, at: NOON })).toMatchObject({ ok: false, status: 500 })
  })
  it('refuses a date that is not one', async () => expect(await dayAvailability({ businessId: 'b', date: "2026-13-99", partySize: 2 })).toMatchObject({ ok: false, status: 400 }))
})
