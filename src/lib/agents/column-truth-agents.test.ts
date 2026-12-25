/**
 * COLUMN-TRUTH — wages nobody can price are "not known", never $25 an hour and never $0; and work that never ran before
 * stays off until the owner turns it on.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ prompts: [] as string[] }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/lib/staff/team3-fake-db')).fakeDb }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/aria/revenue-snapshot', async (orig) => ({ ...(await orig<object>()), getRevenueSnapshot: async () => ({ revenue: 100, transaction_count: 1 }) }))

import { fakeDb, reset, rowsOf, state } from '@/lib/staff/team3-fake-db'
import { getLabourRealtime } from '@/lib/aria/labour-realtime'
import { BaseAgent } from './base-agent'
import { CustomerAcquisitionAgent } from './customer-acquisition-agent'
import { FlashRevenueAgent } from './flash-revenue-agent'
import { ReconciliationAgent } from './reconciliation-agent'

const agent = <T>(C: new (db: never) => T) => new C(fakeDb as never) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
const person = (id: string, first: string, cents: number | null) => ({ id, business_id: 'b1', first_name: first, last_name: 'T', status: 'active', pay_rate_cents: cents, hourly_rate: null })
const onNow = (id: string, by: 'staff_member_id' | 'staff_id' = 'staff_member_id') => rowsOf('pos_timesheets').push({ id: 'o' + id, business_id: 'b1', [by]: id, clock_in: new Date(Date.now() - 2 * 3_600_000).toISOString(), clock_out: null })
const worked = (id: string, daysAgo: number, hours: number) => rowsOf('pos_timesheets').push({ id: 'w' + id, business_id: 'b1', staff_member_id: id, clock_in: new Date(Date.now() - daysAgo * 86_400_000).toISOString(), clock_out: 'x', hours_worked: hours })

beforeEach(() => {
  h.prompts.length = 0
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const P = BaseAgent.prototype as unknown as Record<string, unknown>
  P.claudeReason = async (o: { user: string }) => { h.prompts.push(o.user); return 'Said.' }
  P.claudeStructured = async (o: { user: string }) => { h.prompts.push(o.user); return null }
  reset({ businesses: [{ id: 'b1', name: 'Test Cafe', industry: 'cafe' }], staff_members: [person('1', 'Mia', 3000), person('2', 'Cal', null)] })
})

describe('labour right now', () => {
  it('uses each person’s own rate', async () => {
    onNow('1')
    expect(await getLabourRealtime('b1')).toMatchObject({ cost_so_far: 60, labour_pct: 60, labour_known: true, unpaid_rate_names: [], active_staff_names: ['Mia T'] })
  })
  it('somebody with no rate is named, not costed at $25', async () => {
    onNow('1'); onNow('2', 'staff_id')
    expect(await getLabourRealtime('b1')).toMatchObject({ cost_so_far: 60, labour_known: false, unpaid_rate_names: ['Cal T'], active_staff_count: 2 })
  })
  it('a failed read is not "nobody is working"', async () => {
    onNow('1'); state.fail = t => (t === 'pos_timesheets' ? 'down' : null)
    expect((await getLabourRealtime('b1')).labour_known).toBe(false)
  })
})

describe('next week’s cash', () => {
  const run = async () => { await agent(ReconciliationAgent).generateCashFlowForecast('b1'); return rowsOf('cash_flow_forecasts')[0] }
  it('knows the wages when every shift has a rate', async () => {
    worked('1', 2, 10)
    expect(await run()).toMatchObject({ predicted_payroll: 300 })
  })
  it('says not known when a shift has none, and does not call the week safe', async () => {
    worked('1', 2, 10); worked('2', 3, 8)
    const f = await run()
    expect(f).toMatchObject({ predicted_payroll: null, opening_cash_position: null, closing_cash_position: null })
    expect(f.risk_level).not.toBe('low')
    expect(f.risk_reason).toContain('1 shift has no pay rate on file (8 hours).')
  })
  it('the month’s profit is not known either, and the writer is told not to give a figure', async () => {
    const d = new Date(); worked('1', 0, 10); worked('2', 0, 8)
    for (const t of rowsOf('pos_timesheets')) t.clock_in = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 15)).toISOString()
    await agent(ReconciliationAgent).generateMonthlyPL('b1', d.getUTCMonth() + 1, d.getUTCFullYear())
    expect(rowsOf('monthly_pl_reports')[0]).toMatchObject({ labour_cost: null, total_expenses: null, ebitda: null })
    expect(h.prompts[0]).toContain('NOT KNOWN')
  })
})

describe('off until the owner turns it on', () => {
  it('the website writer does nothing on its own', async () => {
    await agent(CustomerAcquisitionAgent).run('b1')
    expect(h.prompts).toEqual([]); expect(rowsOf('aeo_content_pieces')).toEqual([])
  })
  it('and runs when the owner presses the button', async () => {
    const r = await agent(CustomerAcquisitionAgent).run('b1', { ownerAsked: true }) as { errors: Error[] }
    expect(r.errors).toEqual([]); expect(rowsOf('business_aeo_profiles')).toHaveLength(1)
  })
  const post = async () => { const data: Record<string, unknown> = {}; const n = await agent(FlashRevenueAgent).executeCommunityPost({ message_text: 'Half price' }, 'b1', data); return { n, data } }
  it('a flash post is a draft', async () => {
    expect((await post()).n).toBe(0)
    expect(rowsOf('community_posts')[0]).toMatchObject({ body: 'Half price', status: 'draft', published_at: null })
  })
  it('unless they said publish', async () => {
    rowsOf('agent_settings').push({ business_id: 'b1', agent_type: 'flash_revenue', enabled: true, config: { publish_community_posts: true } })
    expect((await post()).n).toBe(1)
    expect(rowsOf('community_posts')[0].status).toBe('published')
  })
})
