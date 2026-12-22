import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_: string, f: unknown) => f }))
import { GET } from './route'

const ago = (d: number) => new Date(Date.now() - d * 86400000).toISOString()
const run = async () => (await (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://x'))).json()
const ledger = () => h.db.tables.pos_loyalty_transactions ?? []

beforeEach(() => {
  h.db = schemaDb({
    businesses: [{ id: 'A', name: 'A', user_id: 'u', slug: 'a', is_active: true, loyalty_points_expiry_months: 12 }],
    pos_customers: [
      { id: 'old', business_id: 'A', name: 'Old', points_balance: 120, last_visit_at: ago(400) },
      { id: 'soon', business_id: 'A', name: 'Soon', points_balance: 50, last_visit_at: ago(345) },
      { id: 'new', business_id: 'A', name: 'New', points_balance: 9, last_visit_at: ago(3) },
    ],
  })
})

describe('B18 — expired points always leave a history entry', () => {
  it('zeroes the balance AND writes the matching ledger row', async () => {
    expect(await run()).toMatchObject({ expired: 1, warned: 1, failed: 0 })
    expect(h.db.tables.pos_customers.map(c => c.points_balance)).toEqual([0, 50, 9])
    expect(ledger().find(l => l.customer_id === 'old')).toMatchObject({ type: 'adjustment', points_delta: -120, reward_redeemed: 'Points expired (inactivity)' })
  })

  it('no ledger entry, no expiry: a refused entry gives the points back', async () => {
    h.db.fail['pos_loyalty_transactions:insert'] = 'refused'
    expect(await run()).toMatchObject({ expired: 0, failed: 1 })
    expect(h.db.tables.pos_customers[0].points_balance).toBe(120)
  })

  it('run every day, the 30-day warning is noted once', async () => {
    await run(); await run(); await run()
    expect(ledger().filter(l => l.customer_id === 'soon')).toHaveLength(1)
  })
})
