/**
 * COLUMN-TRUTH — Stripe sends an event again only when the answer is not a 2xx. A subscription change the database
 * refused used to be logged, marked as handled and answered 200, so it was lost for good.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, event: {} as Record<string, unknown> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('stripe', () => ({ default: class { webhooks = { constructEvent: () => h.event } } }))
vi.mock('@/lib/stripe', async orig => ({ ...(await orig<object>().catch(() => ({}))), stripe: { webhooks: { constructEvent: () => h.event } } }))

const send = async () => {
  const { POST } = await import('./route')
  const r = await (POST as unknown as (q: Request) => Promise<Response>)(new Request('http://x', { method: 'POST', headers: { 'stripe-signature': 's' }, body: '{}' }))
  return r.status
}

describe('a subscription change that does not save', () => {
  beforeEach(() => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'w'); vi.stubEnv('STRIPE_SECRET_KEY', 'k')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.event = { id: 'e1', type: 'customer.subscription.deleted', data: { object: { id: 'sub', customer: 'cus' } } }
    h.db = schemaDb({ business_subscriptions: [{ business_id: 'b1', stripe_customer_id: 'cus', status: 'active' }] })
  })
  it('is saved, marked handled and answered 200', async () => {
    expect(await send()).toBe(200)
    expect(h.db.tables.business_subscriptions[0].status).toBe('canceled')
    expect(h.db.tables.stripe_events[0].processed).toBe(true)
  })
  it('asks Stripe to send it again, and is not marked handled', async () => {
    h.db.fail['business_subscriptions:update'] = 'down'
    expect(await send()).toBe(500)
    expect(h.db.tables.stripe_events[0].processed).toBe(false)
  })
})
