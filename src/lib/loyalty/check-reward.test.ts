/** POS-1 — a reward is only saved when the till can really give it. */
import { describe, expect, it } from 'vitest'
import { memoryDb } from '@/lib/aria/test-fakes/memory-db'
import { checkReward } from './check-reward'

const db = memoryDb({ pos_products: [{ id: 'p1', business_id: 'b1' }, { id: 'p2', business_id: 'b1' }, { id: 'px', business_id: 'b2' }], pos_categories: [{ id: 'c1', business_id: 'b1' }] })
const go = (type: string, cost: unknown, config: unknown) => checkReward(db.client as never, 'b1', type, cost, config)

describe('saving a reward', () => {
  it('needs a name, a price and something to give', async () => {
    expect(await go('redemption', 100, { product_ids: ['p1'] })).toMatchObject({ ok: false, error: 'Give the reward a name.' })
    expect(await go('redemption', 0, { name: 'Coffee', product_ids: ['p1'] })).toMatchObject({ ok: false, status: 400 })
    expect(await go('redemption', 100, { name: 'Coffee', product_ids: [], category_ids: [] })).toMatchObject({ ok: false, error: 'Pick at least one item or category it pays for.' })
  })
  it('refuses another business\'s item', async () => expect(await go('redemption', 100, { name: 'x', product_ids: ['p1', 'px'] })).toMatchObject({ ok: false, status: 400 }))
  it('keeps what the screen does not show, and the old single item follows the new choice', async () => {
    expect(await go('redemption', 100, { name: 'Coffee', image_url: 'pic', product_id: 'p1', product_ids: ['p2'], category_ids: ['c1'] }))
      .toEqual({ ok: true, cost: 100, config: { name: 'Coffee', image_url: 'pic', product_id: 'p2', product_ids: ['p2'], category_ids: ['c1'] } })
  })
  it('a stamp card has no points price', async () => expect(await go('stamp_reward', undefined, { category_ids: ['c1'] })).toMatchObject({ ok: true, cost: null, config: { product_id: null } }))
})
