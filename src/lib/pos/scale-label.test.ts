/** POS-2 — scale labels: the owner's layout, a bad scan is refused, and an item is never guessed. */
import { beforeEach, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/api/with-error-capture', () => ({ withBusinessContext: (_n: string, f: (...a: unknown[]) => unknown) => (req: Request) => f(req, {}, { supabase: h.db.client, businessId: 'b1', userId: 'u1' }) }))
import { PATCH } from '@/app/api/pos/till-options/route'
import { DEFAULT_LABELS, goodCheckDigit, readLabel, readLabelFormat, scanLabel, type LabelFormat } from './scale-label'

const withCheck = (twelve: string) => { for (let d = 0; d < 10; d++) if (goodCheckDigit(twelve + d)) return twelve + d; throw new Error() }
const on: LabelFormat = { ...DEFAULT_LABELS, on: true }
const ham = { id: 'ham', name: 'Ham', price: 1, sku: '12345', price_per_kg: 24.9, is_weight_based: true, is_active: true }
const brie = { id: 'brie', name: 'Brie', price: 9, sku: 'BRIE', barcode: '00077', is_active: true }
beforeEach(() => { h.db = memoryDb({ businesses: [{ id: 'b1', enterprise_policies: { tips: { on: true, percents: [10] } } }] }) })

it('checks the check digit against real barcodes', () => { expect([goodCheckDigit('9300675024235'), goodCheckDigit('4006381333931'), goodCheckDigit('4006381333932'), goodCheckDigit('123')]).toEqual([true, true, false, false]) })
it('reads nothing until the owner turns it on, and leaves every other barcode alone', () => {
  const label = withCheck('201234500715')
  expect(readLabel(label, readLabelFormat(null))).toBeNull()
  expect(['4006381333931', '1234567890', 'ABC', withCheck('251234500715')].map(c => readLabel(c, on))).toEqual([null, null, null, null])
})
it('a price label is the item at that price', () => { expect(scanLabel(withCheck('201234500715'), [ham, brie], on)).toEqual({ product: { ...ham, price: 7.15, name: 'Ham · label A$7.15', is_weight_based: false } }) })
it('a weight label is priced from the price per kg, to the cent', () => {
  expect(scanLabel(withCheck('211234500500'), [ham, brie], on)).toMatchObject({ product: { price: 12.45, name: 'Ham · 0.500kg' } })
  expect(scanLabel(withCheck('211234500333'), [ham], on)).toMatchObject({ product: { price: 8.29 } }) // 8.2917
})
it('follows the layout: a check digit for the price, longer codes, a leading 0 the scanner dropped', () => {
  expect(readLabel(withCheck('201234590715'), { ...on, priceCheck: true })).toMatchObject({ item: '12345', value: 715 })
  expect(readLabel(withCheck('201234560715'), { ...on, itemDigits: 6 })).toMatchObject({ item: '123456', value: 715 })
  expect(readLabel(withCheck('021234500715').slice(1), { ...on, price: ['02'] })).toMatchObject({ item: '12345', kind: 'price', value: 715 })
})
it('finds the item by a short code, or by the whole label with zeros for the price', () => {
  expect(scanLabel(withCheck('200007700500'), [ham, brie], on)).toMatchObject({ product: { id: 'brie', price: 5 } })
  expect(scanLabel(withCheck('200055500500'), [{ ...brie, barcode: withCheck('200055500000') }], on)).toMatchObject({ product: { id: 'brie', price: 5 } })
})
it('says why instead of guessing', () => {
  const bad = withCheck('201234500715').slice(0, 12), wrong = bad + ((Number(withCheck(bad)[12]) + 1) % 10)
  const said = (c: string, ps: Parameters<typeof scanLabel>[1]) => (scanLabel(c, ps, on) as { error: string }).error
  expect(said(wrong, [ham])).toMatch(/Scan it again/)
  expect(said(withCheck('201234500000'), [ham])).toMatch(/no price/)
  expect(said(withCheck('209999900500'), [ham])).toMatch(/No item has the code 99999/)
  expect(said(withCheck('200000000500'), [{ ...ham, sku: '0' }])).toMatch(/No item/)
  expect(said(withCheck('201234500500'), [ham, { ...brie, sku: '12345' }])).toMatch(/both have the code/)
  expect(said(withCheck('201234500500'), [{ ...ham, is_active: false }])).toMatch(/No item/)
  expect(said(withCheck('210007700500'), [brie])).toMatch(/no price per kg/)
})
it('the owner\'s layout is kept beside the other choices, and one start cannot mean both', async () => {
  const send = (labels: unknown) => (PATCH as unknown as (r: Request) => Promise<Response>)(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ scale_labels: labels }) }))
  const mine = { on: true, price: ['22'], weight: ['23'], itemDigits: 4, priceCheck: true }
  expect(await (await send(mine)).json()).toMatchObject({ scale_labels: mine, tips: { on: true } })
  expect(readLabelFormat(h.db.tables.businesses[0].enterprise_policies)).toEqual(mine)
  expect((await send({ ...mine, weight: ['22'] })).status).toBe(400)
  expect((await send({ ...mine, price: ['93'] })).status).toBe(400)
  expect((await send({ ...mine, price: [], weight: [] })).status).toBe(400)
})
