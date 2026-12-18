import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 C3 — scheduled_pdf_reports has send_hour_aest + page_path (+ NOT NULL created_by),
// not hour_aest / pages_allowed. The fake table below rejects unknown columns the way PostgREST
// does (PGRST204 / 42703), so the API-name version of the routes goes red here.
//
// MUTATION CHECK: restore `hour_aest: hourAest` / `pages_allowed: ...` in route.ts's insert, or
// the hour_aest select, or `updates[k] = body[k]` in [id]/route.ts — the matching test goes red.

const REAL_COLS = new Set(['id', 'business_id', 'created_at', 'created_by', 'day_of_month', 'day_of_week', 'frequency', 'include_share_link', 'is_active', 'label', 'last_sent_at', 'next_send_at', 'page_path', 'recipients', 'send_hour_aest'])
const inserted: Array<Record<string, unknown>> = []
const updated: Array<Record<string, unknown>> = []
let deleteError: { message: string } | null = null

function badCols(keys: string[]) {
  const bad = keys.filter(k => !REAL_COLS.has(k))
  return bad.length ? { message: `column ${bad[0]} does not exist`, code: '42703' } : null
}

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { id: 'b1' }, error: null }) }
      return q
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: (cols: string) => {
        const err = badCols(cols.split(',').map(s => s.trim()))
        const row = { id: 'r1', label: 'Weekly', frequency: 'weekly', day_of_week: 1, day_of_month: null, send_hour_aest: 9, recipients: [], page_path: '/dashboard', include_share_link: true, is_active: true, next_send_at: null, last_sent_at: null, created_at: 'x', business_id: 'b1' }
        const q = {
          eq: () => q,
          order: async () => ({ data: err ? null : [row], error: err }),
          maybeSingle: async () => ({ data: err ? null : row, error: err }),
        }
        return q
      },
      insert: (r: Record<string, unknown>) => {
        const err = badCols(Object.keys(r))
        if (!err) inserted.push(r)
        return { select: () => ({ single: async () => ({ data: err ? null : { id: 'r1', next_send_at: 'n' }, error: err }) }) }
      },
      delete: () => ({ eq: async () => ({ error: deleteError }) }),
      update: (r: Record<string, unknown>) => ({
        eq: async () => { const err = badCols(Object.keys(r)); if (!err) updated.push(r); return { error: err } },
      }),
    }),
  },
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

beforeEach(() => { inserted.length = 0; updated.length = 0; deleteError = null })

describe('scheduled-reports API writes the real scheduled_pdf_reports columns', () => {
  it('POST stores send_hour_aest, page_path and created_by; client body unchanged', async () => {
    const { POST } = await import('./route')
    const res = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://t/api/scheduled-reports', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ business_id: 'b1', label: 'Weekly', frequency: 'weekly', day_of_week: 1, hour_aest: 9, recipients: [{ name: 'a', email: 'a@x.co' }], pages_allowed: ['/dashboard/pos'], include_share_link: true }),
    }))
    expect(res.status).toBe(200)
    expect(inserted).toHaveLength(1)
    expect(inserted[0]).toMatchObject({ send_hour_aest: 9, page_path: '/dashboard/pos', created_by: 'u1' })
  })

  it('GET reads real columns and still returns hour_aest / pages_allowed', async () => {
    const { GET } = await import('./route')
    const res = await (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://t/api/scheduled-reports?business_id=b1'))
    expect(res.status).toBe(200)
    const d = await res.json()
    expect(d.reports[0]).toMatchObject({ hour_aest: 9, pages_allowed: ['/dashboard'] })
    expect(d.reports[0]).not.toHaveProperty('send_hour_aest')
  })

  it('PATCH writes hour_aest into send_hour_aest', async () => {
    const { PATCH } = await import('./[id]/route')
    const res = await (PATCH as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://t/api/scheduled-reports/r1', {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hour_aest: 18, is_active: false }),
    }), { params: { id: 'r1' } })
    expect(res.status).toBe(200)
    expect(updated[0]).toEqual({ send_hour_aest: 18, is_active: false })
  })

  // LIVE-REPAIR-3 follow-up — DELETE discarded the delete's error and always said ok.
  // MUTATION CHECK: drop the delErr check in [id]/route.ts — this test goes red.
  it('DELETE reports a failed delete', async () => {
    const { DELETE } = await import('./[id]/route')
    const del = DELETE as unknown as (r: Request, c: unknown) => Promise<Response>
    deleteError = { message: 'permission denied' }
    expect((await del(new Request('http://t/x', { method: 'DELETE' }), { params: { id: 'r1' } })).status).toBe(500)
    deleteError = null
    expect((await del(new Request('http://t/x', { method: 'DELETE' }), { params: { id: 'r1' } })).status).toBe(200)
  })
})
