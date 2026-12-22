import { describe, it, expect } from 'vitest'
import { schemaDb } from '@/lib/testing/schema-db'
import { upsertByKey } from './upsert-by-key'

const P = (sku: string, name: string, extra: Record<string, unknown> = {}) => ({ business_id: 'A', sku, name, ...extra })

describe('upsertByKey — for keys Postgres has no full unique index on', () => {
  it('the plain upsert it replaces is refused by the live schema (why this exists)', async () => {
    const db = schemaDb()
    const { error } = await db.from('pos_products').upsert([P('1', 'Milk')], { onConflict: 'business_id,sku' })
    expect(error.code).toBe('42P10')
    const partial = await db.from('pos_customers').upsert([{ business_id: 'A', name: 'x', square_customer_id: '1' }], { onConflict: 'business_id,square_customer_id' })
    expect(partial.error.code).toBe('42P10') // a PARTIAL unique index cannot be a conflict target
  })

  it('updates the row that exists, adds the one that does not, and never touches another business', async () => {
    const db = schemaDb({ pos_products: [P('1', 'Old', { cost_price: 2 }), { ...P('1', 'Theirs'), business_id: 'B' }] })
    const r = await upsertByKey(db, 'pos_products', [P('1', 'New'), P('2', 'Fresh')], { key: ['business_id', 'sku'] })
    expect(r).toMatchObject({ inserted: 1, updated: 1, skipped: 0, error: null })
    expect(db.tables.pos_products.map(p => [p.business_id, p.sku, p.name])).toEqual([['A', '1', 'New'], ['B', '1', 'Theirs'], ['A', '2', 'Fresh']])
  })

  it('insertOnly: an import cannot switch a known customer\'s consent back or zero their spend', async () => {
    const db = schemaDb({ pos_customers: [{ business_id: 'A', square_customer_id: 's1', name: 'Mia', marketing_consent: true, total_spent: 90 }] })
    await upsertByKey(db, 'pos_customers', [{ business_id: 'A', square_customer_id: 's1', name: 'Mia L', marketing_consent: false, total_spent: 0 }], { key: ['business_id', 'square_customer_id'], insertOnly: ['marketing_consent', 'total_spent'] })
    expect(db.tables.pos_customers[0]).toMatchObject({ name: 'Mia L', marketing_consent: true, total_spent: 90 })
  })

  it('ignoreExisting leaves a known row alone', async () => {
    const db = schemaDb({ pos_products: [P('1', 'Old')] })
    expect(await upsertByKey(db, 'pos_products', [P('1', 'New')], { key: ['business_id', 'sku'], ignoreExisting: true })).toMatchObject({ inserted: 0, updated: 0 })
    expect(db.tables.pos_products[0].name).toBe('Old')
  })

  it('a refused write comes back as an error, and rows from two businesses are refused outright', async () => {
    const db = schemaDb()
    db.fail['pos_products:insert'] = 'nope'
    expect((await upsertByKey(db, 'pos_products', [P('1', 'x')], { key: ['business_id', 'sku'] })).error?.message).toBe('nope')
    const mixed = await upsertByKey(schemaDb(), 'pos_products', [P('1', 'x'), { ...P('2', 'y'), business_id: 'B' }], { key: ['business_id', 'sku'] })
    expect(mixed.error?.message).toMatch(/differs/)
  })
})
