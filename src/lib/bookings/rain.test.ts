/** BEAT-THEM-1 — the rain plan: only the wet hours, only outdoor tables, nobody moved outside, and no claim from too few wet days. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, sold: [] as Array<{ date: string; revenue: number }> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'none' } }) } }))
vi.mock('@/lib/aria/revenue-snapshot', () => ({ getRevenueByDay: async () => h.sold }))
vi.mock('@/lib/aria/signals/geocode', () => ({ geocodeAddress: async () => null }))
vi.mock('@/lib/staff/shift-requests-store', () => ({ loadPicture: async () => ({ days: { shifts: [{ staff_member_id: 'a', start_time: '2027-01-08T12:00:00', end_time: '2027-01-08T20:00:00', break_minutes: 30 }, { staff_member_id: 'b', start_time: '2027-01-08T18:00:00', end_time: '2027-01-09T01:00:00', break_minutes: 0 }, { staff_member_id: 'c', start_time: '2027-01-08T12:00:00', end_time: '2027-01-08T20:00:00', absent: {} }] } }), reprice: async () => null, totalsFor: () => () => ({}) }))
import { bringIn, rainPlan, readForecast } from './rain'
import { planRain, wetHours, wetTrade } from './rain-rules'
import { undoMoves } from './make-room'
import { isOutdoors } from '@/lib/booking/outside'

const B = '11111111-1111-4111-8111-111111111111', D = '2027-01-08', NOW = new Date('2027-01-08T01:00:00Z') /* noon */
let wetAt: number[] = []
/** Their stamps are the END of each hour. */
const answer = () => { const time: string[] = [], precipitation: number[] = [], precipitation_probability: number[] = []; for (const d of [D, '2027-01-09', '2027-01-10']) for (let i = 0; i < 24; i++) { time.push(`${d}T${String(i).padStart(2, '0')}:00`); const wet = d === D && wetAt.includes(i - 1); precipitation.push(wet ? 3 : 0); precipitation_probability.push(wet ? 80 : 10) } return { hourly: { time, precipitation, precipitation_probability }, daily: { time: [D], precipitation_sum: [6] } } }
const row = (id: string, name: string, party: number, table_id: string, time = '19:00') => ({ id, business_id: B, customer_name: name, party_size: party, booking_date: D, booking_time: time, duration_minutes: 60, table_id, status: 'confirmed', source: 'public_form', created_at: NOW.toISOString() })
const where = () => Object.fromEntries(h.db.tables.bookings.map(b => [b.id, b.table_id])), table = (id: string, seats: number, seating_area: string) => ({ id, business_id: B, name: id, seats, status: 'available', element_type: 'table', archived_at: null, seating_area })
beforeEach(() => {
  wetAt = [18, 19]; h.sold = []; vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(answer()))))
  h.db = schemaDb({
    businesses: [{ id: B, name: 'Sip', timezone: 'Australia/Melbourne', lat: -37.8, lng: 144.9, booking_table_mode: 'auto' }], booking_availability: [], pos_outlets: [], pos_purchase_orders: [], staff_shifts: [],
    pos_tables: [table('p4', 4, 'Patio'), table('p2', 2, 'Patio'), table('in4', 4, 'Main'), table('in2', 2, 'Window')],
    bookings: [row('a', 'Ann Lee', 4, 'p4'), row('b', 'Bo', 2, 'p2'), row('c', 'Cy', 2, 'in4'), row('lunch', 'Di', 2, 'p2', '15:00')],
    agent_settings: [{ business_id: B, agent_type: 'table_moves', enabled: false, updated_at: '2027-01-08T00:00:00.000Z', config: { placed: ['a', 'b', 'c', 'lunch'].map(id => ({ id, date: D, area: null })), log: [] } }],
  })
})
it('the biggest group comes in, a small one makes way, the rest are for staff to ask; lunch in the dry is left alone', async () => {
  const r = await rainPlan(B, NOW); expect(r.days).toHaveLength(1); const d = r.days[0]; expect([d.from, d.to, d.outside]).toEqual([1080, 1200, 2]); expect(d.rostered).toEqual({ people: 2, hours: 14.5 })
  expect(d.moves.map(m => [m.booking_id, m.to])).toEqual([['c', 'in2'], ['a', 'in4']]); expect(d.stay).toMatchObject([{ id: 'b', why: 'no_room', message: expect.stringContaining('7:00 pm booking today') }])
  const m = await bringIn(B, D, d.key, NOW); expect(m).toMatchObject({ ok: true, moved: 2 }); expect(where()).toEqual({ a: 'in4', b: 'p2', c: 'in2', lunch: 'p2' }); if (m.ok) expect(await undoMoves(B, m.id, NOW)).toEqual({ ok: true }); expect(where()).toEqual({ a: 'p4', b: 'p2', c: 'in4', lunch: 'p2' })
})
it('a dry forecast gives no card; no forecast and no address say so', async () => { wetAt = []; expect(await rainPlan(B, NOW)).toEqual({ state: 'ok', days: [], trade: null }); vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 500 }))); expect((await rainPlan(B, NOW)).state).toBe('no_forecast'); h.db.tables.businesses[0].lat = null; expect((await rainPlan(B, NOW)).state).toBe('no_address') })
it('rain that is over is not planned for, and a stale plan moves nobody', async () => { wetAt = [9]; expect((await rainPlan(B, NOW)).days).toEqual([]); wetAt = [18, 19]; expect(await bringIn(B, D, 'old', NOW)).toMatchObject({ ok: false }); expect(where()).toMatchObject({ a: 'p4' }) })
it('a guest who chose outside is asked, not moved', async () => { h.db.tables.agent_settings = []; expect((await rainPlan(B, NOW)).days[0]).toMatchObject({ moves: [], stay: [{ id: 'a', why: 'chose' }, { id: 'b', why: 'chose' }] }) })
it('their hour stamp is the end of the hour', async () => { const f = await readForecast(1, 1, 'Australia/Melbourne'); expect(wetHours(f!.hours[D]).map(x => x.hour)).toEqual([18, 19]) })
it('their midnight is the last hour of the day before', async () => { vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ hourly: { time: ['2027-01-09T00:00'], precipitation: [3], precipitation_probability: [80] }, daily: { time: [D], precipitation_sum: [3] } })))); expect((await readForecast(1, 1, 'Australia/Melbourne'))!.hours).toEqual({ [D]: [{ hour: 23, mm: 3, chance: 80 }] }) })
it('a little rain or a small chance is not rain', () => { expect(wetHours([{ hour: 1, mm: 0.2, chance: 90 }, { hour: 2, mm: 5, chance: 30 }])).toEqual([]); expect(planRain([], [], [], 15)).toEqual({ moves: [], stay: [], outside: 0 }) })
it('wet days against dry ones of the same weekday, and nothing from too few', () => {
  const days: Array<{ date: string; revenue: number }> = [], rain: Record<string, number> = {}; for (let w = 0; w < 8; w++) for (const [o, rev] of [[0, 1000], [1, 500]] as const) { const d = new Date(Date.UTC(2026, 9, 5 + w * 7 + o)).toISOString().slice(0, 10), wet = w < 3; days.push({ date: d, revenue: wet ? rev * 0.8 : rev }); rain[d] = wet ? 9 : 0 }
  expect(wetTrade(days, rain)).toEqual({ wet_days: 6, pct: -20 }); expect(wetTrade(days.slice(2), rain)).toEqual({ wet_days: 4, pct: null }); expect(wetTrade(days, {})).toEqual({ wet_days: 0, pct: null })
})
it('outdoors by name', () => { expect(isOutdoors({ seating_area: 'Patio' })).toBe(true); expect(isOutdoors({ seating_area: null, zone: 'Outdoor' })).toBe(true); expect(isOutdoors({ seating_area: 'Main Floor', section: '1', zone: 'Main' })).toBe(false) })
