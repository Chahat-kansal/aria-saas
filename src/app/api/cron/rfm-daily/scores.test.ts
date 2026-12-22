import { describe, it, expect, vi, beforeEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
import { GET } from './route'

const run = async () => { const r = await (GET as unknown as (q: Request) => Promise<Response>)(new Request('http://x')); return { status: r.status, ...(await r.json()) } }
const now = () => new Date(Date.now() - 86400000).toISOString()

describe('nightly customer scores', () => {
  beforeEach(() => {
    h.db = schemaDb({
      customers: [{ id: 'c1', business_id: 'A', name: 'Jo', customer_segment: 'Champions' }],
      // 1,000 sales by somebody else come first: Jo's sales are on the second page.
      pos_sales: [...Array(1000)].map((_, i) => ({ id: `a${i}`, business_id: 'A', customer_id: 'x', status: 'completed', total_amount: 5, created_at: now() }))
        .concat([...Array(12)].map((_, i) => ({ id: `z${i}`, business_id: 'A', customer_id: 'c1', status: 'completed', total_amount: 50, created_at: now() }))),
    })
  })
  it('scores land, and sales past the first 1,000 count', async () => {
    expect(await run()).toMatchObject({ status: 200, total: 1 })
    expect(h.db.tables.customers[0].customer_segment).not.toBe('Lost')
    expect(h.db.tables.customers[0].rfm_score).toMatch(/^55/)
  })
  it('scores that cannot be saved are not reported as a good run', async () => {
    h.db.fail['customers:upsert'] = 'refused'
    expect(await run()).toMatchObject({ status: 500, failed: 1 })
  })
  it('sales that cannot be read stop the run: nobody is relabelled Lost', async () => {
    h.db.fail['pos_sales:select'] = 'down'
    expect((await run()).status).toBe(500)
    expect(h.db.tables.customers[0].customer_segment).toBe('Champions')
  })
})
