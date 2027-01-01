import { beforeEach, describe, expect, it, vi } from 'vitest'
/** MS-OFF-SWITCH — "hold a flagged member's points" holds them: at the scan, at the counter and in what the till is told. A sale already made is never undone. */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/lib/staff/team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('@/lib/staff/team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/api/with-error-capture', async () => { const { fakeDb } = await import('@/lib/staff/team3-fake-db'); return { withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: (r: Request, c: unknown, x: unknown) => unknown) => (r: Request, c: unknown) => f(r, c, { supabase: fakeDb, userId: 'u-owner', businessId: 'b1' }) } })
vi.mock('@/lib/aria/briefing-invalidate', () => ({ markBriefingStale: async () => {} }))
vi.mock('@/lib/aria/customer-pii', () => ({ decryptCustomerPII: () => ({}) }))
import { createHash } from 'crypto'
import { reset, rowsOf, state } from '@/lib/staff/team3-fake-db'
import { HELD_WORDS, heldMembers, isHeld } from './hold'
import { GET as flags, POST as flagsPost } from '@/app/api/loyalty/fraud/route'
import { GET as tillConfig } from '@/app/api/pos/loyalty/config/route'
import { POST as redeem } from '@/app/api/pos/loyalty/redeem/route'
import { POST as ownerRedeem } from '@/app/api/loyalty/redeem/route'
import { POST as scan } from '@/app/api/loyalty/redeem-scan/route'

type J = Record<string, any>
const hit = async (f: unknown, b?: J) => { const r = await (f as (r: Request, c?: unknown) => Promise<Response>)(new Request('http://t/x', b ? { method: 'POST', body: JSON.stringify(b) } : undefined), {}); return { status: r.status, j: await r.json() as J } }
const spend = (x: J = {}) => hit(redeem, { customer_id: 'c1', type: 'redeem', points_delta: -10, ...x }), pts = () => rowsOf('pos_customers')[0].points_balance
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true }], pos_loyalty_config: [{ business_id: 'b1', program_type: 'points', point_value_cents: 1, fraud_auto_hold: false }],
    pos_customers: [{ id: 'c1', business_id: 'b1', name: 'Dot', points_balance: 100, stamps_count: 0, loyalty_identity_id: 'i1', deleted_at: null, created_at: 'x' }, { id: 'c2', business_id: 'b1', name: 'Ed', points_balance: 100, stamps_count: 0 }],
    loyalty_identity: [{ id: 'i1', redeem_token_hash: createHash('sha256').update('tok').digest('hex'), redeem_token_expires_at: '2099-01-01T00:00:00Z', redeem_token_consumed_at: null }],
    loyalty_fraud_flags: [{ id: 'f1', business_id: 'b1', customer_id: 'c1', flag_type: 'point_spike', details: {}, resolved: false }, { id: 'f2', business_id: 'b2', customer_id: 'c2', flag_type: 'point_spike', details: {}, resolved: false }], pos_sales: [{ id: 's1', business_id: 'b1' }],
  })
})
describe('holding points', () => {
  it('off, a flag stops nothing', async () => { expect(await heldMembers('b1')).toEqual([]); expect((await spend()).status).toBe(200); expect(pts()).toBe(90); expect((await hit(tillConfig)).j.config.held).toEqual([]) })
  it('on, the member cannot spend anywhere, nothing is taken, and their code is not used up; others can', async () => {
    expect((await hit(flagsPost, { action: 'hold', on: true })).j).toEqual({ ok: true, hold_on: true }); expect((await hit(flags)).j.hold_on).toBe(true)
    expect(await spend()).toMatchObject({ status: 409, j: { error: HELD_WORDS } }); expect((await hit(ownerRedeem, { customer_id: 'c1', business_id: 'b1', points_to_redeem: 10 })).status).toBe(409)
    for (const action of ['resolve', 'consume']) expect((await hit(scan, { token: 'tok', action })).status, action).toBe(409)
    expect(rowsOf('loyalty_identity')[0].redeem_token_consumed_at).toBeNull(); expect(pts()).toBe(100); expect(rowsOf('pos_loyalty_transactions')).toEqual([]); expect((await hit(tillConfig)).j.config.held).toEqual(['c1']); expect((await spend({ customer_id: 'c2' })).status).toBe(200)
  })
  it('resolving the flag, or switching the hold off, releases them', async () => {
    await hit(flagsPost, { action: 'hold', on: true }); await hit(flagsPost, { action: 'resolve', id: 'f1' }); expect((await spend()).status).toBe(200)
    rowsOf('loyalty_fraud_flags')[0].resolved = false; expect(await isHeld('b1', 'c1')).toBe(true); await hit(flagsPost, { action: 'hold', on: false }); expect((await spend()).status).toBe(200)
  })
  it('points for a sale that is already made are still taken', async () => { await hit(flagsPost, { action: 'hold', on: true }); expect((await spend({ sale_id: 's1' })).status).toBe(200); expect(pts()).toBe(90) })
  it('when it cannot be checked nothing is given, and the setting is not shown as off', async () => {
    state.fail = t => (t === 'pos_loyalty_config' ? 'down' : null); expect((await spend()).status).toBe(503); expect(pts()).toBe(100); expect((await hit(flags)).j.hold_on).toBeNull(); state.fail = null
    await hit(flagsPost, { action: 'hold', on: true }); state.fail = t => (t === 'loyalty_fraud_flags' ? 'down' : null); expect((await spend()).status).toBe(503); state.fail = null
  })
})
