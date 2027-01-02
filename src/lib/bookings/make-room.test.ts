/** BEAT-THEM-1 — making room: the fewest guests moved, never one who chose their table, all or nothing, and it can be put back. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, rpc: null as unknown as (p: Record<string, unknown>) => unknown }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), rpc: async (f: string, p: Record<string, unknown>) => (f === "move_bookings_atomic" ? { data: null, error: { code: "PGRST202", message: "none" } } : { data: h.rpc(p), error: null }) } }))
import { bookAfter, look, makeRoom, recentMoves, undoMoves } from './make-room'
import { planRoom, type RoomBooking, type RoomTable } from './make-room-rules'

const B = '11111111-1111-4111-8111-111111111111', D = '2027-01-15', NOW = new Date('2027-01-08T01:00:00Z')
const T = (id: string, seats: number, o: Partial<RoomTable> = {}): RoomTable => ({ id, name: id, seats, area: null, target: true, open: true, ...o })
const K = (id: string, party: number, table_id: string, o: Partial<RoomBooking> = {}): RoomBooking => ({ id, name: id, party, start: 1140, duration: 60, table_id, movable: true, area: null, ...o })
const six = { party: 6, start: 1140, duration: 60 }

describe('the plan', () => {
  it('a couple at the big table moves to a small one', () => expect(planRoom(six, [T('six', 6), T('two', 2)], [K('ann', 2, 'six')], 15)).toMatchObject({ table_id: 'six', moves: [{ booking_id: 'ann', from: 'six', to: 'two' }] }))
  it('no move when a table is free, and no plan when nothing can work', () => { expect(planRoom(six, [T('six', 6)], [], 15)).toEqual({ table_id: 'six', moves: [] }); expect(planRoom(six, [T('six', 6), T('two', 2)], [K('a', 4, 'six')], 15)).toBeNull(); expect(planRoom({ ...six, party: 9 }, [T('six', 6)], [], 15)).toBeNull() })
  it('a guest who chose their table stays', () => expect(planRoom(six, [T('six', 6), T('two', 2)], [K('ann', 2, 'six', { movable: false })], 15)).toBeNull())
  it('a guest who asked for an area stays in it', () => { const t = [T('six', 6, { area: 'Window' }), T('two', 2, { area: 'Main' })]; expect(planRoom(six, t, [K('ann', 2, 'six', { area: 'Window' })], 15)).toBeNull(); expect(planRoom(six, [...t, T('w', 2, { area: 'Window' })], [K('ann', 2, 'six', { area: 'Window' })], 15)?.moves[0].to).toBe('w') })
  it('one after another: the last table is emptied first', () => expect(planRoom(six, [T('six', 6), T('four', 4), T('two', 2)], [K('b', 4, 'six'), K('c', 2, 'four')], 15)?.moves.map(m => [m.booking_id, m.to])).toEqual([['c', 'two'], ['b', 'four']]))
  it('two bookings in the way both move, to different tables', () => expect(planRoom({ ...six, duration: 120 }, [T('six', 6), T('x', 2), T('y', 2)], [K('a', 2, 'six'), K('b', 2, 'six', { start: 1215 }), K('z', 2, 'y', { start: 1215 })], 15)?.moves.map(m => m.to)).toEqual(['x', 'x']))
  it('the fewest moves win over the smaller table', () => expect(planRoom({ ...six, party: 4 }, [T('four', 4), T('five', 5), T('m', 3), T('n', 2)], [K('a', 3, 'four'), K('b', 2, 'm'), K('c', 2, 'five')], 15)).toMatchObject({ moves: [{ booking_id: 'c', to: 'n' }] }))
  it('the time between bookings counts, and never more than three move', () => { expect(planRoom(six, [T('six', 6), T('two', 2)], [K('a', 2, 'six'), K('b', 2, 'two', { start: 1210, movable: false })], 15)).toBeNull(); expect(planRoom({ ...six, duration: 300 }, [T('six', 6), T('a', 2), T('b', 2)], [0, 1, 2, 3].map(i => K('g' + i, 2, 'six', { start: 1140 + i * 75 })), 15)).toBeNull() })
  it('nobody is moved onto a table people sit at now', () => expect(planRoom(six, [T('six', 6), T('two', 2, { open: false })], [K('ann', 2, 'six')], 15)).toBeNull())
  it('a big room is quick', () => { const t = Array.from({ length: 60 }, (_, i) => T('t' + i, 2 + (i % 5))), b = t.map((x, i) => K('b' + i, x.seats, x.id)), at = Date.now(); expect(planRoom(six, t, b, 15)).toBeNull(); expect(Date.now() - at).toBeLessThan(1500) })
})

const row = (id: string, name: string, party: number, table_id: string, o = {}) => ({ id, business_id: B, customer_name: name, party_size: party, booking_date: D, booking_time: '19:00', duration_minutes: 60, table_id, status: 'confirmed', source: 'public_form', created_at: NOW.toISOString(), ...o })
const where = () => Object.fromEntries(h.db.tables.bookings.map(b => [b.id, b.table_id]))
beforeEach(() => {
  h.db = schemaDb({
    businesses: [{ id: B, name: 'Sip', timezone: 'Australia/Melbourne', booking_table_mode: 'auto' }], booking_availability: [], booking_services: [],
    pos_tables: [['six', 6], ['four', 4], ['two', 2]].map(([id, seats]) => ({ id, business_id: B, name: id, seats, status: 'available', element_type: 'table', archived_at: null })),
    bookings: [row('b4', 'Bea', 4, 'six'), row('b2', 'Cy', 2, 'four')],
    agent_settings: [{ business_id: B, agent_type: 'table_moves', enabled: false, updated_at: '2027-01-08T00:00:00.000Z', config: { placed: [{ id: 'b4', date: D, area: null }, { id: 'b2', date: D, area: null }], log: [] } }],
  })
  h.rpc = p => { const b = row('new', String(p.p_customer_name), Number(p.p_party_size), 'six'); h.db.tables.bookings.push(b); return b }
})
describe('on the real bookings', () => {
  const found = async () => { const r = await look(B, D, six, NOW); if (r.state !== 'moves') throw new Error(r.state); return r }
  it('a day that refused six takes them, and nobody is at two tables', async () => {
    const r = await found(), m = await makeRoom(B, D, six, r.plan.key, 'Dee', NOW); expect(m).toMatchObject({ ok: true }); if (!m.ok) return
    expect(where()).toEqual({ b4: 'four', b2: 'two' }); expect(await bookAfter(B, m.id, { date: D, time: '19:00', party: 6, name: 'Dee', phone: null }, NOW)).toMatchObject({ ok: true }); expect(await undoMoves(B, m.id, NOW)).toMatchObject({ ok: false, error: expect.stringContaining('Dee') }); expect(where()).toMatchObject({ b4: 'four', new: 'six' })
  })
  it('put back, once', async () => { const r = await found(), m = await makeRoom(B, D, six, r.plan.key, 'Dee', NOW); if (!m.ok) throw new Error(m.error); expect(await recentMoves(B)).toHaveLength(1); expect(await undoMoves(B, m.id, NOW)).toEqual({ ok: true }); expect(where()).toEqual({ b4: 'six', b2: 'four' }); expect(await undoMoves(B, m.id, NOW)).toMatchObject({ ok: false }); expect(await recentMoves(B)).toEqual([]) })
  it('a booking Aria did not seat herself never moves', async () => { h.db.tables.agent_settings = []; expect(await look(B, D, six, NOW)).toEqual({ state: 'none' }) })
  it('a plan that changed since is not carried out', async () => { const r = await found(); h.db.tables.bookings[1].table_id = 'two'; expect(await makeRoom(B, D, six, r.plan.key, 'Dee', NOW)).toMatchObject({ ok: false }); expect(where()).toEqual({ b4: 'six', b2: 'two' }) })
  it('the table went to somebody else: everybody goes back', async () => { const r = await found(), m = await makeRoom(B, D, six, r.plan.key, 'Dee', NOW); if (!m.ok) throw new Error(m.error); h.rpc = () => null; expect(await bookAfter(B, m.id, { date: D, time: '19:00', party: 6, name: 'Dee', phone: null }, NOW)).toMatchObject({ ok: false, error: expect.stringContaining('back where they were') }); expect(where()).toEqual({ b4: 'six', b2: 'four' }) })
  it('a failed write half-way leaves nobody moved', async () => { const r = await found(), from = h.db.from; let n = 0; h.db.from = t => { const q = from(t), u = q.update; if (t === 'bookings') q.update = (p: Record<string, unknown>) => { if (++n === 2) h.db.fail['bookings:update'] = 'down'; else delete h.db.fail['bookings:update']; return u(p) }; return q }; expect(await makeRoom(B, D, six, r.plan.key, 'Dee', NOW)).toMatchObject({ ok: false }); expect(where()).toEqual({ b4: 'six', b2: 'four' }) })
  it('today, a party already due does not move; a past time and a shop without tables say so', async () => { const late = new Date('2027-01-15T08:30:00Z'); expect(await look(B, D, { ...six, start: 1170 }, late)).toEqual({ state: 'none' }); expect(await look(B, '2027-01-07', six, NOW)).toEqual({ state: 'past' }); h.db.tables.pos_tables = []; expect(await look(B, D, six, NOW)).toEqual({ state: 'no_tables' }) })
})
