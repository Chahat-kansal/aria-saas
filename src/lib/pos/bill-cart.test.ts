/** POS-2 — the order on the till and the bill on the server say the same thing. */
import { describe, expect, it } from 'vitest'
import { coursesOf, lastRound, toPay, toSend, withBillLines, type OrderLine } from './bill-cart'
import { withWaiting, type Bill } from '@/components/pos/open-bills/useOpenBills'
import { gstIn } from '@/components/pos/open-bills/bill-print'
import { takesTabs } from './kitchen-text'

const P = { id: 'p1', name: 'Coffee', price: 5, tax_rate: 10 }
const o = (over: Partial<OrderLine> = {}): OrderLine => ({ product: P, qty: 1, unitPrice: 5, ...over })
const bl = (id: string, over = {}) => ({ id, product_id: 'p1', product_name: 'Coffee', product_sku: null, quantity: 1, unit_price: 5, discount_percent: 0, tax_rate: 10, tax_code_id: null, modifiers: [], item_notes: null, variant_id: null, variant_name: null, seat_number: null, course: null, line_total: 5, created_at: '2026-12-23T01:00:00Z', sent_at: null, ready: false, ...over })
const ref = { id: 'b', label: 'Table 4', table_id: null, paid: [] }

describe('what waits', () => {
  it.each([
    ['no courses', [null, null], [false, false]],
    ['a drink without a course and a second course', [null, 2], [false, true]],
    ['entrée and main', [1, 2], [false, true]],
    ['one course', [2, 2], [false, false]],
  ])('%s', (_n, courses, held) => {
    expect(toSend(courses.map(course => o({ course })), 'later').map(l => l.hold)).toEqual(held)
  })
  it('lists the courses with the plain items first', () => { expect(coursesOf([o({ course: 2 }), o()])).toEqual([0, 2]) })
})

describe('paying a bill', () => {
  it('three rounds of one thing are one line that pays for all three', () => {
    const cart = toPay(ref, [bl('a'), bl('b', { quantity: 2 }), bl('c', { item_notes: 'decaf' })], [P])
    expect(cart.map(c => [c.qty, c.bill_lines])).toEqual([[3, [{ id: 'a', qty: 1 }, { id: 'b', qty: 2 }]], [1, [{ id: 'c', qty: 1 }]]])
  })
  it('every cent of a discounted line is on one of its parts', () => {
    const cart = [{ ...toPay(ref, [bl('a'), bl('b'), bl('c')], [P])[0], discount_percent: 33 }]
    const out = withBillLines(cart, [{ quantity: 3, line_total: 10.05 }])
    expect(out.map(l => l.line_id)).toEqual(['a', 'b', 'c'])
    expect(Math.round(out.reduce((s, l) => s + l.line_total, 0) * 100)).toBe(1005)
  })
  it('fewer than the bill has pays for fewer; more than it has is a new line', () => {
    const one = toPay(ref, [bl('a', { quantity: 3 })], [P])[0]
    expect(withBillLines([{ ...one, qty: 1 }], [{ quantity: 1, line_total: 5 }])).toMatchObject([{ line_id: 'a', quantity: 1 }])
    expect(withBillLines([{ ...one, qty: 4 }], [{ quantity: 4, line_total: 20 }]).map(l => l.quantity)).toEqual([3, 1])
  })
  it('an ordinary order is not touched', () => { const items = [{ quantity: 1, line_total: 5 }]; expect(withBillLines([o()], items)).toBe(items) })
  it('same again is the last round only, without what is sold out', () => {
    const r = lastRound([bl('a'), bl('b', { created_at: '2026-12-23T02:00:00Z' }), bl('c', { product_id: 'p2', product_name: 'Cake', created_at: '2026-12-23T02:00:00Z' })], [P, { id: 'p2', name: 'Cake', price: 7 }], p => p.id === 'p2')
    expect(r.order.map(x => [x.product.name, x.bill])).toEqual([['Coffee', undefined]]); expect(r.soldOut).toEqual(['Cake'])
  })
})

describe('the list while the internet is away', () => {
  const bill = { id: 'b', number: null, name: 'Sam', table_id: null, label: 'Sam', covers: null, opened_at: '', customer_id: null, total: 10, paid: 0, part_payments: [], lines: [bl('a'), bl('b')] } as Bill
  it('shows an order that is still on this device', () => {
    const waiting = [{ ref: 's', at: 0, business_id: 'x', label: 'Sam', state: 'waiting', tries: 1, last_try: 0, reason: null, cart: [], order: { op: 'add', bill_id: 'b', send_id: 's', table_id: null, name: 'Sam', served_by: null, outlet_id: null, customer_id: null, lines: toSend([o({ qty: 2 })], 'none') } }] as never
    expect(withWaiting([bill], waiting)[0]).toMatchObject({ total: 20, lines: [{ id: 'a' }, { id: 'b' }, { pending: true, quantity: 2 }] })
  })
  it('a bill paid here is not offered again; one paid in part shows the rest', () => {
    expect(withWaiting([bill], [], new Map([['a', 1], ['b', 1]]))).toEqual([])
    expect(withWaiting([bill], [], new Map([['a', 1]]))).toMatchObject([{ total: 5, lines: [{ id: 'b' }] }])
  })
})
it('GST-free items carry no GST on the printed bill', () => { expect(gstIn([{ line_total: 11, tax_rate: 10 }, { line_total: 4, tax_rate: 0 }])).toBe(1) })
it('cafés, restaurants, pubs and bars get tabs; a barber and a bottle shop do not', () => { expect(['cafe', 'restaurant', 'Small bar', 'pub', 'barber', 'liquor', null].map(takesTabs)).toEqual([true, true, true, true, false, false, false]) })
