// STEAL-1 P4 — exact distance to the nearest reward, and the sale path never touches it.
// MUTATION CHECK (docs/aria/RUN-STEAL-1.md): dropping the rule_type filter goes red.
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeRecordingSupabase, has, type Call, type Result } from '@/lib/aria/test-fakes/recording-supabase'
import { progressLine, rewardProgress, type ProgressInput } from './closest-reward'

const h = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: h.from } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withBusinessContext: (_n: string, f: (r: Request, c: unknown, x: unknown) => unknown) => (r: Request) => f(r, {}, { businessId: 'b1' }) }))
import { GET } from '@/app/api/loyalty/closest-reward/route'

const rule = (name: string, need: number, rule_type = 'redemption') => ({ rule_type, threshold_value: need, config: { name } })
const base: ProgressInput = { programEnabled: true, programType: 'points', points: 0, stamps: 0, stampsToReward: 10, stampRewardText: 'Free item', rules: [rule('Free Lunch', 500), rule('Any Pastry', 150), rule('Free Flat White', 200)] }
const line = (o: Partial<ProgressInput>) => { const p = rewardProgress({ ...base, ...o }); return p ? progressLine(p) : null }

describe('rewardProgress', () => {
  it('nearest reward, exact points left', () => { expect(line({ points: 110 })).toBe('40 points to go for: Any Pastry'); expect(line({ points: 149 })).toBe('1 point to go for: Any Pastry') })
  it('exactly enough is enough, and the dearest claimable one is named', () => {
    expect(line({ points: 150 })).toBe('You have enough points for: Any Pastry')
    expect(rewardProgress({ ...base, points: 210 })).toMatchObject({ ready: { name: 'Free Flat White' }, next: { name: 'Free Lunch', left: 290 } })
  })
  it('a "spend A$20" or "5th visit" rule is not a reward costing 20 or 5 points', () =>
    expect(line({ points: 1, rules: [rule('Spend bonus', 20, 'spend_threshold'), rule('Fifth visit', 5, 'visit_count'), rule('Any Pastry', 150)] })).toBe('149 points to go for: Any Pastry'))
  it('stamps venues count stamps', () => { expect(line({ programType: 'stamps', stamps: 9 })).toBe('1 stamp to go for: Free item'); expect(line({ programType: 'stamps', stamps: 10 })).toBe('You have enough stamps for: Free item') })
  it('programme off, or no rewards set up: nothing', () => { expect(line({ programEnabled: false })).toBeNull(); expect(line({ rules: [] })).toBeNull() })
})

describe('the route', () => {
  const C = '11111111-1111-4111-8111-111111111111', S = '22222222-2222-4222-8222-222222222222'
  let calls: Call[]
  const db = (ledgerAgeMs: number | null) => {
    const f = makeRecordingSupabase((c: Call): Result => ({ error: null, data:
      c.table === 'pos_loyalty_transactions' ? (ledgerAgeMs === null ? null : { created_at: new Date(Date.now() - ledgerAgeMs).toISOString() })
        : c.table === 'pos_customers' ? { points_balance: 110, stamps_count: 0 }
          : c.table === 'pos_loyalty_config' ? { program_enabled: true, program_type: 'points' } : base.rules }))
    calls = f.calls; h.from.mockImplementation(f.client.from)
  }
  const get = async (q: string) => (await (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://x/?' + q))).json()
  beforeEach(() => h.from.mockReset())
  it('answers for this business\'s customer only', async () => {
    db(null)
    expect(await get('customer_id=' + C)).toEqual({ line: '40 points to go for: Any Pastry', ready: true })
    expect(calls.every(c => has(c, 'eq', 'business_id', 'b1'))).toBe(true)
  })
  it('a receipt waits until this sale has been counted, rather than showing the old balance', async () => {
    db(null); expect(await get('customer_id=' + C + '&sale_id=' + S)).toEqual({ line: null, ready: false })
    db(200); expect(await get('customer_id=' + C + '&sale_id=' + S)).toEqual({ line: null, ready: false })
    db(5_000); expect((await get('customer_id=' + C + '&sale_id=' + S)).ready).toBe(true)
  })
})

it('THE SALE PATH IS SACRED: neither the till nor the sale engine knows this exists', () => {
  for (const f of ['src/app/pos/(fullscreen)/terminal/page.tsx', 'src/lib/pos/create-sale.ts', 'src/app/api/pos/sale/route.ts', 'src/app/api/pos/sales/route.ts'])
    expect(readFileSync(f, 'utf8')).not.toMatch(/closest-reward|ClosestReward/)
})
