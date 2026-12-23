/** POS-1 — a split bill nobody finished comes back as a held bill. */
import { expect, it } from 'vitest'
import { memoryDb } from '@/lib/aria/test-fakes/memory-db'
import { readUnfinished } from './unfinished-bills'

it('lists an old unpaid draft with its items; not a new one, a part-paid one, an open table or tab, or one with nothing on it', async () => {
  const item = { product_id: 'p1', product_name: 'Latte', quantity: 2, unit_price: 4.5, discount_percent: 0, variant_id: null, variant_name: null, item_notes: 'extra hot', modifiers: [] }
  const s = (id: string, over = {}) => ({ id, business_id: 'b1', status: 'draft', total_amount: 9, customer_id: null, created_at: '2026-06-25T00:00:00.000Z', pos_sale_items: [item], pos_sale_payments: [], ...over })
  const db = memoryDb({ pos_products: [{ id: 'p1', business_id: 'b1', name: 'Latte', price: 5 }], pos_sales: [
    s('old'), s('now', { created_at: '2026-12-23T00:00:00.000Z' }), s('part', { pos_sale_payments: [{ id: 'x' }] }), s('empty', { pos_sale_items: [] }), s('done', { status: 'completed' }), s('tab', { source: 'open_bill' })] })
  const out = await readUnfinished(db.client as never, 'b1', Date.parse('2026-12-23T00:10:00Z'))
  expect(out.map(o => o.id)).toEqual(['sale:old'])
  expect(out[0]).toMatchObject({ total: 9, items: [{ qty: 2, unitPrice: 4.5, label: 'Latte', item_notes: 'extra hot', product: { id: 'p1' } }] })
})
