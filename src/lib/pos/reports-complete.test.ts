/** POS-1 — the reports add up every sale, on the shop's own days, and commission follows the saved rules. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
const PAGE = 1000
/** The real database stops at 1,000 rows; the pretend one does not, so it is made to here. */
const capped = (t: string) => { const q = h.db.from(t), then = q.then.bind(q); let ranged = false; const range = q.range?.bind(q)
  q.range = (a: number, b: number) => { ranged = true; range(a, b); return q }
  q.then = (ok: (v: unknown) => unknown, no: unknown) => then((r: { data: unknown }) => ok(!ranged && Array.isArray(r.data) ? { ...r, data: r.data.slice(0, PAGE) } : r), no)
  return q }
const client = { from: capped, auth: { getUser: async () => ({ data: { user: { id: 'owner' } }, error: null }) } }
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => capped(t) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client }))
vi.mock('@/lib/aria-insights', () => ({ generateInsight: async () => ({ bullets: [] }) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_: string, f: unknown) => f,
  withBusinessContext: (_: string, f: (r: Request, c: unknown, b: unknown) => unknown) => (r: Request, c: unknown) => f(r, c, { supabase: client, userId: 'owner', businessId: 'A' }),
}))
import { GET as SALES } from '@/app/api/pos/reports/sales/route'
import { GET as CASHIER } from '@/app/api/pos/reports/cashier/route'
import { GET as CLOSURES } from '@/app/api/pos/reports/closures/route'
import { GET as COMMISSION } from '@/app/api/pos/reports/commission/route'
import { POST as NEW_RULE } from '@/app/api/pos/commission-rules/route'
import { commissionRows } from '@/lib/pos/commission'
import { venueHour } from '@/lib/pos/read-all'

type Fn = (r: Request, c?: unknown) => Promise<Response>
const get = async (f: unknown) => { const r = await (f as Fn)(new Request('http://x/api?from=2026-12-01&to=2026-12-31')); return { status: r.status, ...(await r.json()) } }

describe('a busy month: 1,500 sales of $10', () => {
  beforeEach(() => {
    h.db = schemaDb({
      businesses: [{ id: 'A', user_id: 'owner', owner_name: 'Sam', is_active: true }], user_active_business: [{ user_id: 'owner', business_id: 'A' }],
      pos_users: [{ id: 'u1', business_id: 'A', name: 'Mia', auth_user_id: '11111111-1111-4111-8111-111111111111' }], pos_outlets: [{ id: 'o1', business_id: 'A', name: 'Main' }],
      pos_cash_sessions: [{ id: 'cs', business_id: 'A', outlet_id: 'o1', status: 'closed', opened_by: '11111111-1111-4111-8111-111111111111', closed_by: 'Mia', opening_float: 100, opened_at: '2026-12-10T00:00:00Z', closed_at: '2026-12-11T00:00:00Z' }],
      // 9:30 pm on the 10th in London is 8:30 am on the 11th in Melbourne.
      pos_sales: Array.from({ length: 1500 }, (_, i) => ({ id: 's' + String(i).padStart(5, '0'), business_id: 'A', sale_number: 'S' + i, session_id: 'cs', status: 'completed', total_amount: 10, payment_method: 'cash', served_by: 'Mia', created_at: '2026-12-10T21:30:00Z' })),
    })
  })
  it('sales report: the whole $15,000, on the shop\'s day', async () => {
    expect(await get(SALES)).toMatchObject({ total_revenue_cents: 1500000, transaction_count: 1500, revenue_by_day: [{ date: '2026-12-11', revenue: 15000 }] })
  })
  it('cashier report', async () => expect((await get(CASHIER)).rows).toMatchObject([{ name: 'Mia', sales: 15000, transactions: 1500 }]))
  it('register closures: every sale, and names instead of ids', async () => {
    expect((await get(CLOSURES)).closures).toMatchObject([{ total_revenue: 15000, transaction_count: 1500, opened_by_name: 'Mia', closed_by_name: 'Mia', outlet_name: 'Main' }])
  })
  it('a rule saved from the report pays on every sale', async () => {
    const r = await (NEW_RULE as unknown as Fn)(new Request('http://x/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'All sales', rule_type: 'percentage', rate: '5' }) }))
    expect(r.status).toBe(201)
    h.db.tables.pos_commission_rules.forEach(x => { x.is_active = true })
    expect((await get(COMMISSION)).rows).toEqual([{ name: 'Mia', total: 15000, rule: '5% of sale', commission: 750 }])
  })
  it.each([SALES, CASHIER, COMMISSION])('sales that cannot be read are an error, not $0', async f => {
    h.db.fail['pos_sales:select'] = 'down'
    expect((await get(f)).status).toBe(500)
  })
})

describe('commission', () => {
  const rule = (x: object) => ({ id: 'r', name: 'r', rule_type: 'percentage', rate: 10, ...x })
  it('a rule for one person comes before the rule for everyone; a small sale earns nothing; a refund takes it back', () => {
    const rows = commissionRows([{ total_amount: 100, served_by: 'Mia' }, { total_amount: -20, served_by: 'Mia' }, { total_amount: 100, served_by: 'Leo' }, { total_amount: 4, served_by: 'Leo' }],
      [rule({ min_sale_cents: 1000 }), rule({ rule_type: 'fixed_per_sale', rate: 2, applies_to_pos_users: ['Mia'] })])
    expect(rows).toEqual([{ name: 'Leo', total: 104, rule: '10% of sale from $10.00', commission: 10 }, { name: 'Mia', total: 80, rule: '$2.00 a sale', commission: 2 }])
  })
  it('a percentage is taken back on a refund', () => expect(commissionRows([{ total_amount: 100 }, { total_amount: -40 }], [rule({})])[0].commission).toBe(6))
})
it('the hour is the shop\'s', () => expect(venueHour('2026-12-10T21:00:00Z', 'Australia/Melbourne')).toBe('8 am'))
