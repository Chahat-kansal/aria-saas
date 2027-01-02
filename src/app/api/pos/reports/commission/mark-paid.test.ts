import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 B9 — "mark paid" updated pos_commission_rules by pos_user_name/status, columns that
// table does not have (live: pos_commissions has pos_user_name, status, paid_at), and discarded the
// error. It now updates pos_commissions, scoped to the business, and surfaces the error.
//
// MUTATION CHECK: point the update back at 'pos_commission_rules' → test 1 red; drop the payErr
// check → test 2 red.

const POS_COMMISSIONS_COLS = new Set(['id', 'business_id', 'sale_id', 'pos_user_name', 'rule_id', 'sale_total_cents', 'commission_rate', 'commission_cents', 'status', 'paid_at', 'notes', 'created_at'])
const updates: Array<{ table: string; values: Record<string, unknown>; filters: Record<string, unknown> }> = []
let forcedError: { message: string } | null = null

// Which shop this is has its own tests (src/lib/auth/shop-wall.test.ts).
vi.mock('@/lib/access/membership', () => ({ reportsDenied: async () => null }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1', userCanUseBusiness: async () => true }))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: (table: string) => {
      if (table === 'user_active_business') {
        const q: Record<string, unknown> = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { business_id: 'b1' }, error: null }) }
        return q
      }
      return {
        update: (values: Record<string, unknown>) => {
          const u = { table, values, filters: {} as Record<string, unknown> }
          updates.push(u)
          const q: Record<string, unknown> = {
            eq: (k: string, v: unknown) => { u.filters[k] = v; return q },
            then: (res: (v: unknown) => unknown) => {
              const bad = table !== 'pos_commissions' || [...Object.keys(values), ...Object.keys(u.filters)].some(k => !POS_COMMISSIONS_COLS.has(k))
              return res({ error: forcedError ?? (bad ? { message: 'column pos_user_name does not exist', code: '42703' } : null) })
            },
          }
          return q
        },
      }
    },
  }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@/lib/aria-insights', () => ({ generateInsight: async () => ({ bullets: [] }) }))

const patch = async (body: unknown) => {
  const { PATCH } = await import('./route')
  return (PATCH as unknown as (r: Request) => Promise<Response>)(new Request('http://t/api/pos/reports/commission', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
}

beforeEach(() => { updates.length = 0; forcedError = null })

describe('commission mark-paid writes pos_commissions', () => {
  it('marks the staff member’s pending commissions paid with paid_at', async () => {
    const res = await patch({ pos_user_name: 'Sam' })
    expect(res.status).toBe(200)
    expect(updates[0].table).toBe('pos_commissions')
    expect(updates[0].values.status).toBe('paid')
    expect(typeof updates[0].values.paid_at).toBe('string')
    expect(updates[0].filters).toEqual({ business_id: 'b1', pos_user_name: 'Sam', status: 'pending' })
  })

  it('surfaces a failed update instead of ok:true', async () => {
    forcedError = { message: 'boom' }
    const res = await patch({ pos_user_name: 'Sam' })
    expect(res.status).toBe(500)
  })
})
