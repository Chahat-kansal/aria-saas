// STEAL-1 P3 — off by default, priced from the database, no alcohol, no dietary claims, never blocks a booking.
// MUTATION CHECK (docs/aria/RUN-STEAL-1.md): removing the DIETARY test from extraAllowed goes red.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { makeRecordingSupabase, has, op, writeOf, type Call, type Result } from '@/lib/aria/test-fakes/recording-supabase'
import { extraAllowed, pickExtra, type ExtraProduct } from './booking-extra'

const h = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: h.from } }))
import { addExtraToBooking, findBookingExtra } from './booking-extra-store'

const p = (o: Partial<ExtraProduct>): ExtraProduct => ({
  id: 'x', name: 'Banana Bread', price: 7, category: 'Bakery', is_active: true, track_stock: false, stock_quantity: null, age_restricted: false,
  is_age_restricted: false, alcohol_percentage: null, is_schedule_drug: false, requires_script: false, quality_hold: false, agent_hidden: false, ...o })

describe('extraAllowed', () => {
  it.each([['no price', { price: 0 }], ['alcohol', { alcohol_percentage: 12 }], ['age restricted', { is_age_restricted: true }], ['sold out', { track_stock: true, stock_quantity: 0 }], ['switched off', { is_active: false }],
    ['gluten free', { name: 'Gluten Free Brownie' }], ['GF', { name: 'GF Brownie' }], ['vegan category', { category: 'Vegan cakes' }], ['nut', { name: 'Nut-free Slice' }], ['dairy-free', { name: 'Dairy-Free Cake' }]] as Array<[string, Partial<ExtraProduct>]>)('never offers: %s', (_n, o) => expect(extraAllowed(p(o))).toBe(false))
  it('offers an ordinary item', () => expect(extraAllowed(p({}))).toBe(true))
})

describe('pickExtra', () => {
  const products = [p({ id: 'bread' }), p({ id: 'croissant', name: 'Croissant' }), p({ id: 'platter', name: 'Brunch Platter', category: 'Breakfast', price: 45 }), p({ id: 'flat', name: 'Flat White', category: 'Coffee' })]
  const sold = new Map([['bread', 9], ['croissant', 20], ['platter', 6], ['flat', 200]])
  it('by time: the best seller that suits, not simply the best seller', () => expect(pickExtra({ products, sold, hour: 9, party: 2 })?.product_id).toBe('croissant'))
  it('by party: something to share for a group', () => expect(pickExtra({ products, sold, hour: 9, party: 5 })?.product_id).toBe('platter'))
  it('nothing people actually buy there: nothing offered', () => {
    expect(pickExtra({ products, sold: new Map([['croissant', 2]]), hour: 9, party: 2 })).toBeNull()
    expect(pickExtra({ products, sold, hour: 20, party: 2 })).toBeNull()
  })
})

describe('the switch and the write', () => {
  let calls: Call[]
  const venue = (on: boolean, product: unknown = p({ id: 'bread', price: 7.5 })) => {
    const f = makeRecordingSupabase((c: Call): Result => {
      if (c.table === 'agent_settings') return { data: on ? { config: { booking_boost: { enabled: true } }, updated_at: 'x' } : null, error: null }
      if (c.table === 'pos_products') return { data: product, error: null }
      if (c.table === 'bookings') return { data: [{ id: 'bk' }], error: null }
      return { data: null, error: null }
    })
    calls = f.calls; h.from.mockImplementation(f.client.from)
  }
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
  it('off by default: nothing is looked up and nothing is written', async () => {
    venue(false)
    expect(await findBookingExtra('b1', '09:00', 2)).toBeNull()
    expect(await addExtraToBooking('b1', 'bk', 'bread')).toBeNull()
    expect(new Set(calls.map(c => c.table))).toEqual(new Set(['agent_settings']))
  })
  it('writes the database name and price to this venue\'s booking only', async () => {
    venue(true)
    expect(await addExtraToBooking('b1', 'bk', 'bread')).toEqual({ name: 'Banana Bread', price: 7.5 })
    const w = calls.find(writeOf)!
    expect(op(w, 'update')!.args[0]).toEqual({ aria_notes: 'Guest asked to add: 1 x Banana Bread (menu price A$7.50 when they booked). Not paid.' })
    expect(has(w, 'eq', 'business_id', 'b1') && has(w, 'eq', 'id', 'bk')).toBe(true)
    expect(has(calls.find(c => c.table === 'pos_products')!, 'eq', 'business_id', 'b1')).toBe(true)
  })
  it('refuses a disallowed item sent by hand, and a failure is a null, not a throw', async () => {
    venue(true, p({ alcohol_percentage: 40 }))
    expect(await addExtraToBooking('b1', 'bk', 'bread')).toBeNull(); expect(calls.some(writeOf)).toBe(false)
    h.from.mockImplementation(() => { throw new Error('down') })
    expect(await addExtraToBooking('b1', 'bk', 'bread')).toBeNull()
  })
  it('the box is not ticked for them, and is unticked again whenever the offer changes', () => {
    const flow = readFileSync('src/components/booking/BookingFlow.tsx', 'utf8')
    expect(flow).toContain('const [wantsExtra, setWantsExtra] = useState(false)')
    expect(flow).toContain('setExtra(null); setWantsExtra(false)')
    expect(flow.match(/setWantsExtra\(true\)/)).toBeNull()
  })
})
