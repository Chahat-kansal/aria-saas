import { beforeEach, describe, expect, it, vi } from 'vitest'
/** TEAM-3 parity rows 105 and 163 — who changed pay is on the record, and the rate on the profile is the rate that is paid. MUTATION CHECK: see RUN-TEAM-3.md. */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))

import { fakeDb, reset, rowsOf, state } from './team3-fake-db'
import { resolveHourlyRateCents } from './pay-rates'
import { describeAudit } from '@/lib/security/activity-feed'
import { PATCH } from '@/app/api/staff/members/[id]/route'
import { POST } from '@/app/api/staff/members/[id]/pay-rates/route'

const SAM = '22222222-2222-4222-8222-222222222222', NOW = new Date('2026-12-16T01:00:00Z')
type J = Record<string, any>
const call = async (f: unknown, b: J) => { const r = await (f as (r: Request, c: unknown) => Promise<Response>)(new Request('http://t', { method: 'POST', body: JSON.stringify(b) }), { params: { id: SAM } }); return { status: r.status, j: await r.json() as J } }
const paid = (d: Date) => resolveHourlyRateCents('b1', SAM, d, undefined, 'Australia/Melbourne', fakeDb as never)
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); reset({ businesses: [{ id: 'b1', user_id: 'u-owner' }], staff_pay_rates: [], audit_logs: [], staff_members: [{ id: SAM, business_id: 'b1', first_name: 'Sam', last_name: 'Ortiz', pay_rate_cents: 3000, pay_type: 'hourly', pay_frequency: 'weekly', superannuation_rate: 12 }] }) })

it('logs a pay change without the figure, and nothing when pay did not move', async () => {
  expect((await call(PATCH, { pay_rate_dollars: 30, position: 'Barista' })).status).toBe(200); expect(rowsOf('audit_logs')).toHaveLength(0)
  expect((await call(PATCH, { pay_rate_dollars: 32.5 })).status).toBe(200); const l = rowsOf('audit_logs')[0] as J; expect(l).toMatchObject({ action: 'team.pay_changed', user_id: 'u-owner' }); expect(JSON.stringify(l.metadata)).not.toMatch(/32|3250|3000/)
  expect(describeAudit({ ...l, user_agent: null, ip_address: null } as never, 'u-owner', new Map()).what).toBe('Changed pay for Sam Ortiz')
})
it('changes nothing when it cannot be logged', async () => { state.fail = (t, op) => (t === 'audit_logs' && op === 'insert' ? 'down' : null); expect((await call(PATCH, { pay_rate_dollars: 40 })).status).toBe(500); expect((await call(POST, { hourly_rate_dollars: 40, effective_from: '2027-01-01' })).status).toBe(500); state.fail = null; expect(rowsOf('staff_members')[0].pay_rate_cents).toBe(3000); expect(rowsOf('staff_pay_rates')).toEqual([]) })
it('a failed read is an error, not "no such person"', async () => { state.fail = (t, op) => (t === 'staff_members' && op === 'select' ? 'down' : null); const r = await call(POST, { hourly_rate_dollars: 40, effective_from: '2027-01-01' }); state.fail = null; expect(r.status).toBe(500); expect(rowsOf('staff_pay_rates')).toEqual([]) })
describe('a dated rate', () => {
  it('starts on its day and not before', async () => { await call(POST, { hourly_rate_dollars: 35, effective_from: '2027-01-01' }); expect(await paid(NOW)).toBe(3000); expect(await paid(new Date('2027-01-05T01:00:00Z'))).toBe(3500) })
  it('does not leave a later change on the profile unpaid', async () => {
    await call(POST, { hourly_rate_dollars: 31, effective_from: '2026-12-01' }); expect(await paid(NOW)).toBe(3100)
    await call(PATCH, { pay_rate_dollars: 33 }); expect(await paid(NOW)).toBe(3300); expect(await paid(new Date('2026-12-10T01:00:00Z'))).toBe(3100)
    await call(PATCH, { pay_rate_dollars: 34 }); expect(await paid(NOW)).toBe(3400); expect(rowsOf('staff_pay_rates')).toHaveLength(2)   // twice in a day is one row
  })
})
