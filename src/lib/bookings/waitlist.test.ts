/** MS-BOOK (M199) — the waitlist: first in line first, a table really held, nobody texted without a press unless the owner said so. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, texts: [] as Array<[string, string]>, smsOk: true, free: {} as Record<string, number>, busyTables: [] as string[], deposit: null as null | { cents: number; rule: string; refund_hours: number } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (to: string, body: string) => { if (h.smsOk) h.texts.push([to, body]); return { ok: h.smsOk } } }))
vi.mock('@/lib/booking/availability', async o => ({ ...(await o<object>()), dayAvailability: async ({ date, partySize }: { date: string; partySize: number }) => ({ ok: true, open: true, times: ['18:00', '19:00'].map(time => ({ time, available: (h.free[`${date} ${time}`] ?? 0) - h.db.tables.bookings.filter(b => b.booking_date === date && b.booking_time === time && b.status !== 'cancelled').length > 0 && partySize <= 6 })), tableFreeAt: (id: string) => !h.busyTables.includes(id) }) }))
vi.mock('./deposit-pay', () => ({ depositFor: async () => h.deposit, askFor: async () => ({ url: 'https://pay' }) }))
import { answer, board, finish, guestWait, join, loadWait, offer, readyToOffer, saveWait, sweep } from './waitlist'
import { normaliseWait, offerText, placeIn } from './waitlist-rules'

const B = '11111111-1111-4111-8111-111111111111', now = new Date('2027-01-08T01:00:00Z') /* noon in Melbourne */, D = '2027-01-15', later = (m: number) => new Date(now.getTime() + m * 60_000)
const online = async (name: string, phone: string, party = 2, time = '19:00', at = now) => { const r = await join(B, { kind: 'online', name, phone, party, date: D, time }, at); if (!r.ok) throw new Error(r.error); return r }
const door = async (name: string, party: number, phone: string | null = '0400000009', at = now) => { const r = await join(B, { kind: 'door', name, phone, party }, at); if (!r.ok) throw new Error(r.error); return r }
const state = async (id: string) => (await loadWait(B)).list.find(w => w.id === id)?.state
beforeEach(() => {
  process.env.MANAGER_TOKEN_SECRET = 'test-secret'; Object.assign(h, { texts: [], smsOk: true, free: {}, busyTables: [], deposit: null }); let n = 0
  h.db = memoryDb({ agent_settings: [], bookings: [], booking_services: [], businesses: [{ id: B, name: 'Sip', timezone: 'Australia/Melbourne', slug: 'sip', booking_link_slug: null }], pos_tables: [{ id: 't2', business_id: B, name: 'Two', seats: 2, status: 'available', archived_at: null }, { id: 't6', business_id: B, name: 'Six', seats: 6, status: 'occupied', archived_at: null }] })
  h.db.rpc.confirm_booking_atomic = (a, t) => { const b = { id: 'b' + ++n, booking_token: 'tok' + n, business_id: a.p_business_id, booking_date: a.p_booking_date, booking_time: a.p_booking_time, status: 'confirmed', notes: a.p_notes, deposit_amount: null, created_at: now.toISOString() }; t.bookings.push(b); return b }
})

describe('joining', () => {
  it('only for a time that is taken, with a mobile, and twice is one place', async () => {
    const a = await online('Ann', '0400000001'), b = await online('Bea', '0400000002', 2, '19:00', later(1)), again = await online('Ann', '+61 400 000 001', 2, '19:00', later(2)); expect([a.place, b.place, again.place, again.id]).toEqual([1, 2, 1, a.id])
    h.free[`${D} 19:00`] = 1; expect(await join(B, { kind: 'online', name: 'C', phone: '0400000003', party: 2, date: D, time: '19:00' }, now)).toMatchObject({ ok: false, error: expect.stringContaining('free now') }); expect(await join(B, { kind: 'online', name: 'C', phone: null, party: 2, date: D, time: '18:00' }, now)).toMatchObject({ ok: false })
  })
  it('a guest sees their own place and nobody else, and no waiting time', async () => {
    await online('Ann', '0400000001'); const b = await online('Bea', '0400000002', 2, '19:00', later(1)), g = await guestWait(b.token, now); expect(g).toMatchObject({ place: 2, state: 'waiting', shop: 'Sip' }); expect(JSON.stringify(g)).not.toContain('Ann'); expect(JSON.stringify(g)).not.toMatch(/0400|minutes/); expect(await guestWait('x'.repeat(72), now)).toBeNull()
  })
})
describe('ask me first', () => {
  it('a table frees: nobody is texted, the owner is asked, and a press holds the table and texts', async () => {
    const a = await online('Ann', '0400000001'); await online('Bea', '0400000002', 2, '19:00', later(1)); h.free[`${D} 19:00`] = 1; await sweep(B, later(2)); expect(h.texts).toEqual([]); expect((await readyToOffer(B, later(2))).map(r => r.name)).toEqual(['Ann', 'Bea'])
    expect(await offer(B, a.id, true, later(3))).toMatchObject({ ok: true, texted: true }); expect(h.texts).toHaveLength(1); expect(h.texts[0][0]).toBe('+61400000001'); expect(h.texts[0][1]).toContain('at 7:00 pm'); expect(h.db.tables.bookings).toMatchObject([{ status: 'pending' }]); expect(await readyToOffer(B, later(3))).toEqual([])
    expect(await offer(B, a.id, true, later(3))).toMatchObject({ ok: false }); expect(h.texts).toHaveLength(1)
  })
  it('yes books it; yes after the time does not', async () => {
    const a = await online('Ann', '0400000001'); h.free[`${D} 19:00`] = 1; await offer(B, a.id, true, now); expect(await answer(a.token, 'yes', null, later(11))).toMatchObject({ ok: false }); expect(await answer(a.token, 'yes', null, later(9))).toMatchObject({ ok: true, manage_url: '/book/sip/manage?token=tok1' }); expect(h.db.tables.bookings[0].status).toBe('confirmed'); expect(await guestWait(a.token, later(9))).toMatchObject({ state: 'accepted', booked: true })
  })
  it('a deposit is agreed to first, then paid, and nothing is confirmed by the yes', async () => {
    const a = await online('Ann', '0400000001'); h.free[`${D} 19:00`] = 1; await offer(B, a.id, true, now); h.deposit = { cents: 2000, rule: 'r', refund_hours: 24 }; expect(await answer(a.token, 'yes', null, later(1))).toMatchObject({ ok: false }); expect(await answer(a.token, 'yes', 2000, later(1))).toEqual({ ok: true, pay_url: 'https://pay' }); expect(h.db.tables.bookings[0].status).toBe('pending')
  })
  it('a text that does not go holds no table and says so', async () => { const a = await online('Ann', '0400000001'); h.free[`${D} 19:00`] = 1; h.smsOk = false; expect(await offer(B, a.id, true, now)).toMatchObject({ ok: false, status: 502 }); expect(h.db.tables.bookings[0].status).toBe('cancelled'); expect((await board(B, now)).rows[0]).toMatchObject({ state: 'waiting', text_failed: true }) })
})
describe('send by itself', () => {
  beforeEach(() => saveWait(B, { mode: 'auto' }))
  it('the first that fits is texted; no answer in time and the next one is', async () => {
    const big = await online('Big', '0400000005', 8), a = await online('Ann', '0400000001', 2, '19:00', later(1)), b = await online('Bea', '0400000002', 2, '19:00', later(2)); h.free[`${D} 19:00`] = 1
    expect(await sweep(B, later(3))).toBe(1); expect(h.texts.map(t => t[0])).toEqual(['+61400000001']); expect(await sweep(B, later(4))).toBe(0)
    expect(await sweep(B, later(14))).toBe(1); expect([await state(big.id), await state(a.id), await state(b.id)]).toEqual(['waiting', 'lapsed', 'offered']); expect(h.db.tables.bookings.map(x => x.status)).toEqual(['cancelled', 'pending'])
  })
  it('not about another day in the night', async () => { await online('Ann', '0400000001'); h.free[`${D} 19:00`] = 1; expect(await sweep(B, new Date('2027-01-08T15:00:00Z'))).toBe(0); expect(await sweep(B, new Date('2027-01-08T22:00:00Z'))).toBe(1) })
  it('no by the guest passes it on', async () => { const a = await online('Ann', '0400000001'), b = await online('Bea', '0400000002', 2, '19:00', later(1)); h.free[`${D} 19:00`] = 1; await sweep(B, later(2)); await answer(a.token, 'no', null, later(3)); await sweep(B, later(3)); await vi.waitFor(async () => expect(await state(b.id)).toBe('offered')) /* saying no also offers it on in the background, by the real clock: by day the two run side by side */; expect(h.texts.map(x => x[0])).toEqual(['+61400000001', '+61400000002']) })
  it('two sweeps at once text one person', async () => { await online('Ann', '0400000001'); h.free[`${D} 19:00`] = 1; await new Promise(r => setTimeout(r, 5)) /* the store tells two writes apart by the millisecond */; await Promise.all([sweep(B, later(1)), sweep(B, later(1))]); expect(h.texts).toHaveLength(1) })
})
describe('at the door', () => {
  it('the smallest free table they fit at, once; a booked or occupied one is not free', async () => {
    const four = await door('Four', 4), two = await door('Two', 2, null, later(1)); let b = await board(B, later(1)); expect(b.rows.map(r => [r.name, r.ready, r.table])).toEqual([['Four', false, null], ['Two', true, 'Two']])
    expect(await offer(B, two.id, true, later(1))).toMatchObject({ ok: true, texted: false }); await door('Pair', 2, '0400000008', later(2)); b = await board(B, later(2)); expect(b.rows.find(r => r.name === 'Pair')?.ready).toBe(false)
    h.db.tables.pos_tables[1].status = 'available'; expect((await board(B, later(2))).rows.find(r => r.id === four.id)).toMatchObject({ ready: true, table: 'Six' }); h.busyTables = ['t6']; expect((await board(B, later(2))).rows.find(r => r.id === four.id)?.ready).toBe(false)
    expect(await finish(B, two.id, 'seated', later(3))).toBe(true); expect(await finish(B, two.id, 'seated', later(3))).toBe(false)
  })
})
describe('the rules', () => {
  it('words and a damaged setting', () => { const w = { kind: 'door', party: 1, name: 'A' } as never; expect(offerText('Sip', w, '7:05 pm', 'L')).toBe('Sip: your table for 1 person is ready. Tell us by 7:05 pm that you are coming: L'); expect(normaliseWait({ mode: 'yes', minutes: 1, list: 'x' })).toEqual({ on: false, mode: 'ask', minutes: 10, list: [] }); expect(placeIn([], 'x')).toBeNull() })
})
