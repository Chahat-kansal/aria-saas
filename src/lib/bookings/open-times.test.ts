/** BEAT-THEM-2 — a guest books a time that looked full: others move by themselves, only when the owner chose it, and go back if the booking fails. */
import { beforeEach, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, lost: false, empty: false, fn: true, dep: null as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), rpc: async (_f: string, p: Record<string, unknown>) => {
  const free = h.db.tables.pos_tables.filter(t => Number(t.seats) >= Number(p.p_party_size) && !h.db.tables.bookings.some(b => b.table_id === t.id && b.booking_date === p.p_booking_date && b.booking_time === p.p_booking_time))
  if (h.lost || !free.length) return { data: h.empty ? { id: null, booking_token: null } : null, error: null }
  const b = { id: 'new', booking_token: 't', business_id: p.p_business_id, customer_name: p.p_customer_name, party_size: p.p_party_size, booking_date: p.p_booking_date, booking_time: p.p_booking_time, duration_minutes: 60, status: 'confirmed', source: 'public_form', table_id: free[0].id }; h.db.tables.bookings.push(b); return { data: b, error: null } } } }))
// What the database function does, once the founder has added it (ddl-pack/36).
vi.mock('./move-in-one', () => ({ moveInOne: async (_b: string, ms: Array<{ booking_id: string; to: string }>, bk: Record<string, unknown> | null) => {
  if (!h.fn) return { state: 'no_function' }
  if (h.lost) return { state: 'changed' }
  for (const m of ms) h.db.tables.bookings.find(b => b.id === m.booking_id)!.table_id = m.to
  const b = { id: 'new', business_id: B, customer_name: bk!.p_customer_name, booking_date: bk!.p_booking_date, booking_time: bk!.p_booking_time, status: 'confirmed', table_id: 'six' }; h.db.tables.bookings.push(b); return { state: 'done', booking: b } } }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@/lib/bookings/deposit-pay', () => ({ depositFor: async () => h.dep, askFor: async () => ({ url: 'x' }) }))
vi.mock('@/lib/booking/guest-email', () => ({ sendConfirmationEmail: async () => true }))
import { takeBooking } from '@/lib/booking/take-booking'
import { asAuto, openTimes } from './open-times'
import type { Floor } from './make-room'

const B = '11111111-1111-4111-8111-111111111111', D = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10), ask = { businessId: B, date: D, partySize: 6 }, seven = async () => { const d = await openTimes(ask); return d.ok && d.times.find(t => t.time === '19:00')?.available }
const book = () => takeBooking({ business_id: B, customer_name: 'Dee', customer_phone: '0400000000', booking_date: D, booking_time: '19:00', party_size: 6 }, 'public_form'), where = () => h.db.tables.bookings.find(b => b.id === 'ann')!.table_id
const auto = (on: boolean) => { h.db.tables.agent_settings = [{ business_id: B, agent_type: 'table_moves', enabled: false, updated_at: '2027-01-01T00:00:00.000Z', config: { auto: on, placed: [{ id: 'ann', date: D, area: null }], log: [] } }] }
beforeEach(() => { Object.assign(h, { lost: false, empty: false, fn: true, dep: null }); h.db = schemaDb({
  businesses: [{ id: B, name: 'Sip', slug: 'sip', is_active: true, bookings_enabled: true, timezone: 'Australia/Melbourne', booking_table_mode: 'auto' }], business_hours: [], booking_services: [], activity_log: [],
  booking_availability: [0, 1, 2, 3, 4, 5, 6].map(d => ({ business_id: B, day_of_week: d, start_time: '18:00', end_time: '21:00', buffer_minutes: 0, is_available: true })),
  pos_tables: [['six', 6], ['two', 2]].map(([id, seats]) => ({ id, business_id: B, name: id, seats, status: 'available', element_type: 'table', archived_at: null })),
  bookings: [{ id: 'ann', business_id: B, customer_name: 'Ann', party_size: 2, booking_date: D, booking_time: '19:00', duration_minutes: 60, table_id: 'six', status: 'confirmed', source: 'public_form', created_at: '2027-01-01T00:00:00Z' }],
}); auto(true) })
it('the owner asks first: the time is full, and the booking is refused as before', async () => { auto(false); expect(await seven()).toBe(false); expect(await book()).toMatchObject({ ok: false, status: 409 }); expect(where()).toBe('six') })
it('by itself: the time is free, the party is booked and the couple moved, with no name kept', async () => { expect(await seven()).toBe(true); expect(where()).toBe('six'); expect(await book()).toMatchObject({ ok: true }); expect(where()).toBe('two'); expect(h.db.tables.bookings.find(b => b.id === 'new')!.table_id).toBe('six'); const kept = JSON.stringify(h.db.tables.agent_settings); expect(kept).toContain('a party of 6'); expect(kept).not.toContain('Dee') })
it('the booking fails: the couple go back', async () => { h.lost = true; expect(await book()).toMatchObject({ ok: false }); expect(where()).toBe('six') })
it('the last table goes to somebody else: the database answers with an empty booking, and the guest is told no', async () => { Object.assign(h, { lost: true, empty: true }); expect(await book()).toMatchObject({ ok: false, status: 409 }); expect(where()).toBe('six') })
it('without the database step nobody is moved, and the guest is told no', async () => { h.fn = false; expect(await book()).toMatchObject({ ok: false, status: 409 }); expect(where()).toBe('six') })
it('a deposit not agreed to moves nobody', async () => { h.dep = { cents: 1000, rule: 'r', refund_hours: 24 }; expect(await book()).toMatchObject({ ok: false, deposit: { cents: 1000 } }); expect(where()).toBe('six') })
it('guests who pick their own table are not moved for, and a small table is never offered', async () => { h.db.tables.businesses[0].booking_table_mode = 'table'; expect(await seven()).toBe(false); h.db.tables.businesses[0].booking_table_mode = 'auto'; const d = await openTimes({ ...ask, partySize: 7 }); expect(d.ok && d.times.some(t => t.available)).toBe(false) })
it('nobody within the hour', () => { const f = { today: D, minute: 1100, bookings: [{ start: 1140, movable: true }, { start: 1170, movable: true }] } as unknown as Floor; expect(asAuto(f, D).bookings.map(b => b.movable)).toEqual([false, true]); expect(asAuto(f, '2099-01-01').bookings[0].movable).toBe(true) })
