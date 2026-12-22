import { describe, it, expect, vi } from 'vitest'

// LIVE-REPAIR-3 C8 — the review request used 'https://g.page/' + place_id + '/review', which is not
// a working link for a Place ID. It must be Google's write-review URL. Wording is unchanged.
//
// MUTATION CHECK: put the g.page line back in route.ts — both tests go red.

const sent: string[] = []
const inserted: Array<Record<string, unknown>> = []

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (t: string) => {
      const q: Record<string, unknown> = {}
      Object.assign(q, {
        select: () => q, eq: () => q, limit: () => q,
        maybeSingle: async () => t === 'businesses'
          ? { data: { id: 'b1', name: 'Sip', google_place_id: 'ChIJN1t_tDeuEmsRUsoyG83frY4' }, error: null }
          : { data: { name: 'Sam Lee', phone: '0400', email: null }, error: null },
        insert: async (r: Record<string, unknown>) => { inserted.push(r); return { error: null } },
      })
      return q
    },
  },
}))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (_to: string, msg: string) => { sent.push(msg); return { ok: true } } }))
vi.mock('@/lib/external-apis', () => ({ sendEmail: vi.fn() }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

describe('reputation review request link', () => {
  it('uses the Place ID write-review URL in the message and the stored link', async () => {
    const { POST } = await import('./route')
    const res = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://t/api/agents/reputation/request', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ customer_id: 'c1' }),
    }))
    expect(res.status).toBe(200)
    const link = 'https://search.google.com/local/writereview?placeid=ChIJN1t_tDeuEmsRUsoyG83frY4'
    expect(sent[0]).toBe('Hi Sam! Hope you enjoyed your visit to Sip. Mind leaving us a quick Google review? It means a lot: ' + link)
    // BROKEN-WRITES-1 — review_requests has no google_review_link column (the insert was refused); the link is
    // kept in the message that was sent.
    expect(inserted[0].message_preview).toContain(link)
    expect(inserted[0]).not.toHaveProperty('google_review_link')
  })
  it('never builds a g.page link', async () => {
    expect(sent.join(' ')).not.toContain('g.page')
  })
})
