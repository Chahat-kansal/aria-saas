import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-SECURITY-LEFTOVERS-1 item 5 — POST /api/community/report accepted any business_id with any
// message_id, so anyone could fill any business's moderation queue. The reported thread
// (marketplace_chats.id — the only reporter sends that) must belong to the business named; 404
// otherwise, and nothing is inserted.
//
// MUTATION CHECK: delete the marketplace_chats ownership lookup → the "other business" and
// "unknown thread" cases go red (a report row is inserted).

const BIZ_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const BIZ_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const CHAT_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' // belongs to BIZ_A
const UNKNOWN = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

const inserts: Array<Record<string, unknown>> = []
let insertError: { message: string } | null = null

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table === 'community_message_reports') {
        return { insert: async (row: Record<string, unknown>) => { if (!insertError) inserts.push(row); return { error: insertError } } }
      }
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      Object.assign(q, {
        select: () => q, limit: () => q,
        eq: (k: string, v: unknown) => { f[k] = v; return q },
        maybeSingle: async () => ({
          data: table === 'marketplace_chats' && f.id === CHAT_A && f.business_id === BIZ_A ? { id: CHAT_A } : null,
          error: null,
        }),
      })
      return q
    },
  },
}))
vi.mock('@/lib/community/session', () => ({ getCommunityMember: async () => null }))

beforeEach(() => { inserts.length = 0; insertError = null })

async function report(body: Record<string, unknown>) {
  const { POST } = await import('./route')
  return POST(new Request('http://t/api/community/report', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
}

describe('community/report', () => {
  it('thread belongs to the business → reported', async () => {
    const res = await report({ message_id: CHAT_A, business_id: BIZ_A, reason: 'spam' })
    expect(res.status).toBe(200)
    expect(inserts).toHaveLength(1)
    expect(inserts[0]).toMatchObject({ message_id: CHAT_A, business_id: BIZ_A, status: 'pending' })
  })
  it("another business's thread → 404, nothing inserted", async () => {
    const res = await report({ message_id: CHAT_A, business_id: BIZ_B })
    expect(res.status).toBe(404)
    expect(inserts).toHaveLength(0)
  })
  it('unknown thread → 404, nothing inserted', async () => {
    const res = await report({ message_id: UNKNOWN, business_id: BIZ_A })
    expect(res.status).toBe(404)
    expect(inserts).toHaveLength(0)
  })
  it('malformed ids → 404 (no uuid cast error reaching the DB)', async () => {
    const res = await report({ message_id: 'x', business_id: BIZ_A })
    expect(res.status).toBe(404)
    expect(inserts).toHaveLength(0)
  })
  it('missing fields → 400 (unchanged)', async () => {
    expect((await report({ business_id: BIZ_A })).status).toBe(400)
  })
  it('insert failure is not reported as ok (RULE 7)', async () => {
    insertError = { message: 'boom' }
    const res = await report({ message_id: CHAT_A, business_id: BIZ_A })
    expect(res.status).toBe(500)
  })
})
