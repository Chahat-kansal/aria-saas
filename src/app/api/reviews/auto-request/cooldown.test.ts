import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, texts: 0 }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), rpc: async () => ({ data: [{ allowed: true, current_count: 1, retry_after: 0 }], error: null }) /* M82: with no limiter nothing is sent */ } }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => { h.texts++; return { ok: true } } }))
import { POST } from './route'

const sale = async () => (await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sale_id: 's1', business_id: 'A' }) }))).json()

beforeEach(() => {
  h.texts = 0
  h.db = schemaDb({
    businesses: [{ id: 'A', name: 'Sip', user_id: 'u', slug: 'sip', review_auto_request_enabled: true, google_place_id: 'p', review_request_min_spend_cents: 100, review_request_cooldown_days: 60 }],
    pos_sales: [{ id: 's1', business_id: 'A', customer_id: 'c1', total_amount: 20, status: 'completed' }],
    pos_customers: [{ id: 'c1', business_id: 'A', name: 'Mia', phone: '0400000000', marketing_consent: true }],
  })
})

describe('a customer is asked for a review once per cooldown, not after every sale', () => {
  it('the first sale sends and is logged; the next two do not send', async () => {
    await sale()
    h.db.tables.review_request_log[0].sent_at ??= new Date().toISOString() // the live column default
    await sale(); await sale()
    expect(h.texts).toBe(1)
  })
  it('two old log rows, or a log that cannot be read, never mean "ask again"', async () => {
    const at = new Date().toISOString()
    h.db.tables.review_request_log = [{ id: 1, customer_id: 'c1', sent_at: at }, { id: 2, customer_id: 'c1', sent_at: at }]
    await sale()
    h.db.fail['review_request_log:select'] = 'down'
    await sale()
    expect(h.texts).toBe(0)
  })
})
