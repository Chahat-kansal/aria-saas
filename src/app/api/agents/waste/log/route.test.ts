import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 C6 — the live waste_log (src/types/database.types.ts) has no `notes` column and
// waste_date has no default. The fake table rejects unknown/missing columns the way Postgres does,
// so the old route (select ...notes..., insert notes, no waste_date) goes red here.
//
// MUTATION CHECK: put `notes` back in the select or the insert — the matching test goes red.

const COLS = new Set(['business_id', 'cost_per_unit', 'created_at', 'id', 'logged_by', 'prevented_by_agent', 'product_id', 'reason', 'total_waste_value', 'units_wasted', 'waste_date'])
const inserted: Array<Record<string, unknown>> = []

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table === 'businesses') {
        const q = { select: () => q, eq: () => q, limit: () => q, order: () => q, range: () => q, maybeSingle: async () => ({ data: { id: 'b1' }, error: null }) }
        return q
      }
      return {
        select: (cols: string) => {
          const bad = cols.split(',').map(c => c.trim()).filter(c => !c.includes('(') && !COLS.has(c))
          const err = bad.length ? { message: `column waste_log.${bad[0]} does not exist`, code: '42703' } : null
          const q = { eq: () => q, gte: () => q, order: () => q, range: async () => ({ data: err ? null : [], error: err }) }
          return q
        },
        insert: (r: Record<string, unknown>) => {
          const bad = Object.keys(r).filter(k => !COLS.has(k))
          const err = bad.length ? { message: `column ${bad[0]} does not exist` }
            : !r.waste_date ? { message: 'null value in column "waste_date" violates not-null constraint' } : null
          if (!err) inserted.push(r)
          return { select: () => ({ maybeSingle: async () => ({ data: err ? null : { id: 'w1', ...r }, error: err }) }) }
        },
      }
    },
  },
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

beforeEach(() => { inserted.length = 0 })

describe('agents/waste/log works against the real waste_log columns', () => {
  it('GET no longer selects the missing notes column', async () => {
    const { GET } = await import('./route')
    const res = await (GET as unknown as () => Promise<Response>)()
    expect(res.status).toBe(200)
  })
  it('POST inserts without notes and with a waste_date', async () => {
    const { POST } = await import('./route')
    const res = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://t/api/agents/waste/log', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ product_id: '11111111-1111-4111-8111-111111111111', units_wasted: 2, cost_per_unit: 1.5, reason: 'other', notes: 'dropped tray' }),
    }))
    expect(res.status).toBe(200)
    expect(inserted[0]).not.toHaveProperty('notes')
    expect(inserted[0].waste_date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(inserted[0].total_waste_value).toBe(3)
  })
})
