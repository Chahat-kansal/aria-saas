import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), rpc: async () => ({ error: null }) } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
import { checkSpendAllowed, getDailySpend } from './cost-guard'

const biz = (id: string, plan: string, more: Record<string, unknown> = {}) => ({ id, plan, name: id, user_id: 'u', slug: id, subscription_status: 'active', ...more })
const spent = (id: string, cents: number) => ({ business_id: id, day: new Date().toISOString().slice(0, 10), total_cost_cents: cents, image_count: 0, web_search_count: 0, chat_count: 0 })

describe('B6 — the daily limit follows the plan the business is on', () => {
  beforeEach(() => {
    h.db = schemaDb({
      businesses: [
        biz('starter', 'starter'), biz('growth', 'growth'), biz('pro', 'pro', { plan_override_by: 'admin' }),
        biz('trial', 'starter', { subscription_status: 'trial' }),
        biz('lapsed', 'pro', { subscription_status: 'trial', trial_ends_at: '2020-01-01T00:00:00Z' }),
      ],
      aria_daily_spend: ['starter', 'growth', 'pro', 'trial', 'lapsed'].map(b => spent(b, 300)),
    })
  })

  it('at $3 spent: starter stops, growth and pro carry on', async () => {
    expect((await checkSpendAllowed('starter', 'chat', 2)).allowed).toBe(false)
    expect((await checkSpendAllowed('growth', 'chat', 2)).allowed).toBe(true)
    expect((await checkSpendAllowed('pro', 'chat', 2)).allowed).toBe(true)
  })

  it('a live trial is a trial of Pro and an ended one is Starter — the same rule as everywhere else', async () => {
    expect((await getDailySpend('trial')).tier).toBe('pro')
    expect((await getDailySpend('lapsed')).tier).toBe('starter')
  })

  it('Pro is never given more than the growth row: no limit was raised', async () => {
    expect((await getDailySpend('pro')).limit_cents).toBe(500)
    expect((await getDailySpend('growth')).limit_cents).toBe(500)
    expect((await getDailySpend('starter')).limit_cents).toBe(200)
  })

  it('a failed plan read gives the LOWEST limits', async () => {
    h.db.fail['businesses:select'] = 'down'
    expect(await getDailySpend('pro')).toMatchObject({ tier: 'starter', limit_cents: 200 })
  })
})
