import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 B11 — the receipt designer (pos/settings/receipts/[id]) PATCHes canvas_height and
// background_color; the allow-list dropped both, so the canvas size and colour never saved. Live
// pos_receipt_templates has canvas_width, canvas_height, background_color and components.
//
// MUTATION CHECK: remove the canvas_height / background_color lines from the PATCH allow-list →
// test 1 red; remove the POST lines → test 2 red.

const writes: Array<{ op: string; values: Record<string, unknown> }> = []

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: (table: string) => {
      const q: Record<string, unknown> = {
        select: () => q, eq: () => q,
        maybeSingle: async () => ({ data: table === 'user_active_business' ? { business_id: 'b1' } : null, error: null }),
        single: async () => ({ data: { id: 't1' }, error: null }),
        update: (values: Record<string, unknown>) => { writes.push({ op: 'update', values }); return q },
        insert: (values: Record<string, unknown>) => { writes.push({ op: 'insert', values }); return q },
      }
      return q
    },
  }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

const req = (method: string, body: unknown) => new Request('http://t/api/pos/receipt-templates/t1', {
  method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})

beforeEach(() => { writes.length = 0 })

describe('receipt templates store the designer fields', () => {
  it('PATCH keeps canvas_height and background_color', async () => {
    const { PATCH } = await import('./route')
    const res = await (PATCH as unknown as (r: Request, c: unknown) => Promise<Response>)(
      req('PATCH', { name: 'Main', elements: [], canvas_height: 950, background_color: '#fafafa' }), { params: { id: 't1' } })
    expect(res.status).toBe(200)
    expect(writes[0].values).toMatchObject({ template_name: 'Main', canvas_height: 950, background_color: '#fafafa' })
  })

  it('POST stores them when sent', async () => {
    const { POST } = await import('../route')
    const res = await (POST as unknown as (r: Request) => Promise<Response>)(
      req('POST', { name: 'New', canvas_width: 302, canvas_height: 700, background_color: '#000000' }))
    expect(res.status).toBe(201)
    expect(writes[0].values).toMatchObject({ canvas_width: 302, canvas_height: 700, background_color: '#000000' })
  })
})
