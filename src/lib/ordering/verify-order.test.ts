// EXTERNAL-1 — the public order route's rules. Each case is something the live route accepted before.
import { describe, expect, it } from 'vitest'
import { verifyOrder, type OrderLineInput, type OrderSettings } from './verify-order'
import { priceOverrides, resolveActiveMenu } from './menu-config'
import { toPublicOrdering } from './public-ordering'
import { vi } from 'vitest'
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))

const on: OrderSettings = { enabled: true, accept_orders: true, pickup_enabled: true, delivery_enabled: false, delivery_fee: 6, min_order_amount: 0, prep_time_minutes: 12 }
const products = [
  { id: 'p1', name: 'Acai Bowl', price: 15, is_active: true, deleted_at: null, track_stock: false, stock_quantity: 0 },
  { id: 'p2', name: 'Brownie', price: 6, is_active: true, deleted_at: null, track_stock: true, stock_quantity: 2 },
  { id: 'off', name: 'Old Pie', price: 5, is_active: false, deleted_at: null },
]
const modifiers = [{ id: 'm1', name: 'Oat milk', price_cents: 80 }]
const go = (lines: OrderLineInput[], o: Partial<Parameters<typeof verifyOrder>[0]> = {}) => verifyOrder({ lines, products, modifiers, settings: on, ...o })

describe('verifyOrder', () => {
  it('adds up in cents and takes names and prices from the database', () => {
    const r = go([{ product_id: 'p1', quantity: 2, modifiers: [{ id: 'm1', name: 'FREE', price_cents: 0 }] }])
    expect(r).toMatchObject({ ok: true, subtotal: 31.6, total: 31.6, readyMinutes: 12, items: [{ product_name: 'Acai Bowl', unit_price: 15, modifiers: [{ name: 'Oat milk', price_cents: 80 }] }] })
  })
  it.each([-1, 0, 1.5, 1000, NaN])('refuses a quantity of %s (a -1 line took money off the card payment)', q =>
    expect(go([{ product_id: 'p1', quantity: 1 }, { product_id: 'p2', quantity: q }])).toMatchObject({ ok: false, status: 400 }))
  it('refuses a switched-off product, an unknown one and an option that is gone', () => {
    expect(go([{ product_id: 'off', quantity: 1 }])).toMatchObject({ ok: false })
    expect(go([{ product_id: 'nope', quantity: 1 }])).toMatchObject({ ok: false })
    expect(go([{ product_id: 'p1', quantity: 1, modifiers: [{ id: 'gone', name: 'Extra', price_cents: 0 }] }])).toMatchObject({ ok: false, error: expect.stringContaining('no longer available') })
  })
  it('names every sold-out item at once, and an uncounted item needs no stock', () => {
    const so = products.map(p => p.id === 'p1' || p.id === 'p2' ? { ...p, status: 'sold_out' } : p)
    expect(go([{ product_id: 'p1', quantity: 1 }, { product_id: 'p2', quantity: 1 }], { products: so })).toEqual({ ok: false, status: 409, soldOut: ['p1', 'p2'], error: 'Sold out: Acai Bowl, Brownie. Please take them out of your order and try again.' })
    expect(go([{ product_id: 'p2', quantity: 3 }], { products: products.map(p => ({ ...p, track_inventory: false })) })).toMatchObject({ ok: true })
  })
  it('refuses more than is in stock, across lines, before anything is written', () =>
    expect(go([{ product_id: 'p2', quantity: 2 }, { product_id: 'p2', quantity: 1 }])).toMatchObject({ ok: false, status: 409, error: 'Only 2 of Brownie left. Please change your order.' }))
  it('refuses when ordering is off or not accepting', () => {
    for (const settings of [null, { ...on, enabled: false }, { ...on, accept_orders: false }]) expect(go([{ product_id: 'p1', quantity: 1 }], { settings })).toMatchObject({ ok: false, status: 403 })
  })
  it('delivery: only when offered, with an address, and the fee is charged', () => {
    const line = [{ product_id: 'p1', quantity: 1 }]
    expect(go(line, { fulfillment: 'delivery', address: '12 Smith St' })).toMatchObject({ ok: false })
    const settings = { ...on, delivery_enabled: true }
    expect(go(line, { settings, fulfillment: 'delivery' })).toMatchObject({ ok: false, error: 'Please enter a delivery address.' })
    expect(go(line, { settings, fulfillment: 'delivery', address: '12 Smith St' })).toMatchObject({ ok: true, deliveryFee: 6, subtotal: 15, total: 21, address: '12 Smith St' })
  })
  it('holds the minimum order', () => expect(go([{ product_id: 'p1', quantity: 1 }], { settings: { ...on, min_order_amount: 20 } })).toMatchObject({ ok: false, error: 'The minimum order is $20.00.' }))
  it('never charges more than the page showed; a lower price is passed on', () => {
    expect(go([{ product_id: 'p1', quantity: 1, unit_price: 12 }])).toMatchObject({ ok: false, status: 409 })
    expect(go([{ product_id: 'p1', quantity: 1, unit_price: 18 }])).toMatchObject({ ok: true, total: 15 })
  })
  it('charges the menu price when this menu shows its own', () => {
    const menu = { menu_key: 'main', is_default: true, active_from: null, active_to: null, days_of_week: null, item_overrides: { p1: { price_override: 12 }, p2: { price_override: -4 } } }
    expect(go([{ product_id: 'p1', quantity: 1, unit_price: 12 }], { overrides: priceOverrides(menu) })).toMatchObject({ ok: true, total: 12 })
    expect(priceOverrides(menu).has('p2')).toBe(false)
  })
})

it('resolveActiveMenu picks the scheduled menu in the venue zone', () => {
  const base = { active_from: null, active_to: null, days_of_week: null }
  const menus = [{ ...base, menu_key: 'main', is_default: true }, { menu_key: 'brekky', is_default: false, active_from: '07:00', active_to: '11:00', days_of_week: [3] }]
  expect(resolveActiveMenu(menus, 'Australia/Melbourne', new Date('2026-12-22T22:00:00Z'))?.menu_key).toBe('brekky') // Wed 9 am
  expect(resolveActiveMenu(menus, 'Australia/Melbourne', new Date('2026-12-23T02:00:00Z'))?.menu_key).toBe('main') // Wed 1 pm
})

describe('toPublicOrdering', () => {
  const row = { enabled: true, accept_orders: true, pickup_enabled: true, delivery_enabled: null, delivery_fee: null, min_order_amount: null, prep_time_minutes: null, settings: {} }
  it('offers no delivery, no PayID and no points unless the venue set them', () => {
    expect(toPublicOrdering(row, null, null)).toMatchObject({ enabled: true, delivery: false, payId: null, pointsPerDollar: 0, readyMinutes: 15 })
    expect(toPublicOrdering(row, { program_enabled: true, program_type: 'stamps', points_per_dollar: 1 }, null).pointsPerDollar).toBe(0)
    expect(toPublicOrdering({ ...row, settings: { payid: ' pay@sip.au ', payid_name: 'Sip' } }, { program_enabled: true, program_type: 'points', points_per_dollar: 2 }, ' Ring the bell ')).toMatchObject({ payId: { id: 'pay@sip.au', name: 'Sip' }, pointsPerDollar: 2, note: 'Ring the bell' })
  })
  it('is off with no settings row', () => expect(toPublicOrdering(null, null, null).enabled).toBe(false))
})
