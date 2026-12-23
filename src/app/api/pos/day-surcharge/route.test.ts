import { beforeEach, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t) } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withBusinessContext: (_n: string, f: (...a: unknown[]) => unknown) => (req: Request) => f(req, {}, { supabase: h.db.client, businessId: 'b1', userId: 'u1' }) }))
import { GET, PUT } from './route'
const put = async (b: unknown) => { const r = await (PUT as (r: Request) => Promise<Response>)(new Request('http://x', { method: 'PUT', body: JSON.stringify(b) })); return { status: r.status, body: await r.json() } }
beforeEach(() => { h.db = memoryDb({ businesses: [{ id: 'b1', timezone: 'Australia/Melbourne', business_state: null }], pos_surcharge_rules: [{ id: 'card', business_id: 'b1', payment_type: 'card', amount: 1.5, is_active: true }, { id: 'other', business_id: 'b2', payment_type: 'day', day_of_week: [0], amount: 9, is_active: true }] }) })

it('is off until it is saved, and touches only this business and only its day rules', async () => {
  const first = await (await (GET as (r: Request) => Promise<Response>)(new Request('http://x'))).json()
  expect(first).toMatchObject({ rules: { saturday: null, sunday: null, public_holiday: null }, notice: null, holidays: { state: null, until: null } })
  const r = await put({ saturday: null, sunday: 10, public_holiday: 15 })
  expect(r.body.notice).toBe('A surcharge of 10% applies on Sundays. A surcharge of 15% applies on public holidays.')
  expect(h.db.tables.pos_surcharge_rules.map(x => [x.id, x.amount, x.is_active]).slice(0, 2)).toEqual([['card', 1.5, true], ['other', 9, true]])
})
it('saved again it changes the same rows; off keeps the row and stops it', async () => {
  await put({ saturday: null, sunday: 10, public_holiday: null }); await put({ saturday: null, sunday: 12, public_holiday: null })
  expect(h.db.tables.pos_surcharge_rules).toHaveLength(3)
  expect((await put({ saturday: null, sunday: null, public_holiday: null })).body.rules.sunday).toBeNull()
  expect(h.db.tables.pos_surcharge_rules[2]).toMatchObject({ amount: 12, is_active: false })
})
it('refuses nonsense and writes nothing', async () => { expect((await put({ saturday: 80, sunday: 10, public_holiday: null })).status).toBe(400); expect(h.db.tables.pos_surcharge_rules).toHaveLength(2) })
