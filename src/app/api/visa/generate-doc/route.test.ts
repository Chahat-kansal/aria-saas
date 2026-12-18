import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 A6 — visa_clients was read by id alone with `.single()`: no owner scope, and an
// unknown id fell through to a generic document. It is now scoped to agent_id = user.id (as the
// sibling visa chat/monitor routes do), uses maybeSingle, and answers 404 when not the caller's.
//
// MUTATION CHECK: drop `.eq('agent_id', user.id)` from the visa_clients query in route.ts and the
// first test goes red (another agent's client is used). Dropping `.is('deleted_at', null)` turns the
// soft-deleted test red; dropping the decryptVisaClient call turns the encrypted-field test red.

const filters: Array<[string, unknown]> = []
process.env.ARIA_MASTER_ENCRYPTION_KEY = '11'.repeat(32)
const CLIENTS: Array<Record<string, unknown>> = [
  { id: 'c-mine', agent_id: 'u1', full_name: 'Mine Person', visa_type: '482', nationality: 'NZ', deleted_at: null },
  { id: 'c-other', agent_id: 'u2', full_name: 'Other Person', visa_type: '189', nationality: 'UK', deleted_at: null },
  { id: 'c-deleted', agent_id: 'u1', full_name: 'Gone Person', visa_type: '482', nationality: 'NZ', deleted_at: '2026-12-01T00:00:00Z' },
  // full_name filled in below, encrypted for business b1 the way visa-encryption stores it
  { id: 'c-enc', agent_id: 'u1', full_name: '', visa_type: '482', nationality: 'IN', deleted_at: null },
  // plaintext that happens to contain ':' — must never be nulled by a failed decrypt
  { id: 'c-colon', agent_id: 'u1', full_name: 'Dr: Jane Roe', email: 'a:b@example.com', visa_type: '482', nationality: 'AU', deleted_at: null },
]

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => {
      const local: Array<[string, unknown]> = []
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => { local.push([c, v]); filters.push([c, v]); return q },
        is: (c: string, v: unknown) => { local.push([c, v]); filters.push([c, v]); return q },
        maybeSingle: async () => {
          const rows = CLIENTS.filter(r => local.every(([c, v]) => (r as Record<string, unknown>)[c] === v))
          return { data: rows[0] ?? null, error: null }
        },
        single: async () => {
          const rows = CLIENTS.filter(r => local.every(([c, v]) => (r as Record<string, unknown>)[c] === v))
          return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: 'PGRST116' } }
        },
      }
      return q
    },
  }),
}))
const create = vi.fn(async () => ({ content: [{ type: 'text', text: 'DOC' }] }))
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create } } }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

async function post(body: unknown): Promise<Response> {
  const { POST } = await import('./route')
  const call = POST as unknown as (r: Request) => Promise<Response>
  return call(new Request('http://aria.test/api/visa/generate-doc', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
}

beforeEach(async () => {
  filters.length = 0; create.mockClear()
  const { encryptField } = await import('@/lib/encryption')
  CLIENTS[3].full_name = encryptField('Encrypted Person', 'b1')
})

describe('POST /api/visa/generate-doc — client is scoped to the caller', () => {
  it("another agent's client is a 404 and never reaches the model", async () => {
    const res = await post({ document_type: 'cover_letter', client_id: 'c-other' })
    expect(res.status).toBe(404)
    expect(create).not.toHaveBeenCalled()
  })

  it("the caller's own client is used", async () => {
    const res = await post({ document_type: 'cover_letter', client_id: 'c-mine' })
    expect(res.status).toBe(200)
    expect((await res.json()).client_name).toBe('Mine Person')
    expect(filters).toContainEqual(['agent_id', 'u1'])
  })

  it('a soft-deleted client is a 404', async () => {
    const res = await post({ document_type: 'cover_letter', client_id: 'c-deleted' })
    expect(res.status).toBe(404)
    expect(create).not.toHaveBeenCalled()
  })

  it('encrypted fields are decrypted before they reach the prompt', async () => {
    const res = await post({ document_type: 'cover_letter', client_id: 'c-enc' })
    expect(res.status).toBe(200)
    expect((await res.json()).client_name).toBe('Encrypted Person')
    const sentPrompt = JSON.stringify((create.mock.calls as unknown as Array<[unknown]>)[0][0])
    expect(sentPrompt).toContain('Encrypted Person')
  })

  it('a plaintext value containing ":" is used as stored, not nulled', async () => {
    // MUTATION CHECK: replace the ENCRYPTED_FIELD_RE pre-filter with `decryptVisaClient(data, bid)`
    // on the whole row and this goes red (client_name comes back null).
    const res = await post({ document_type: 'cover_letter', client_id: 'c-colon' })
    expect(res.status).toBe(200)
    expect((await res.json()).client_name).toBe('Dr: Jane Roe')
  })

  it('no client_id still drafts a generic document', async () => {
    const res = await post({ document_type: 'cover_letter' })
    expect(res.status).toBe(200)
    expect((await res.json()).client_name).toBe('the applicant')
  })
})
