// PARITY-11 P2 — the decisions EXECUTE HOOK: approving a connector proposal carries it out through the
// broker; declining it, or approving any other kind, never reaches the broker.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  row: null as null | Record<string, unknown>,
  executed: [] as Array<{ businessId: string; id: string; userId: string | null }>,
}))

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }) },
    from: () => {
      const q: Record<string, unknown> = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: h.row, error: null }) }
      return q
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => {
      let patch: Record<string, unknown> = {}
      const q: Record<string, unknown> = {
        update: (p: Record<string, unknown>) => { patch = p; return q }, eq: () => q, select: () => q,
        maybeSingle: async () => ({ data: { ...h.row, ...patch }, error: null }),
      }
      return q
    },
  },
}))
vi.mock('@/lib/auth/verify-business-access', () => ({ verifyBusinessAccess: async () => null }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@/lib/moat/recordEvent', () => ({ recordEvent: async () => {} }))
vi.mock('@/lib/access/membership', () => ({ resolveMembership: async () => null, requireDecisionAction: () => null }))
vi.mock('@/lib/access/mask', () => ({ maskDecisionsForMember: (d: unknown) => d, maskDecisionForMember: (d: unknown) => d }))
vi.mock('@/app/api/aria/hypotheses/[id]/route', () => ({ PATCH: async () => new Response('{}') }))
vi.mock('@/lib/owner-app/decisions', async orig => ({
  ...(await orig<typeof import('@/lib/owner-app/decisions')>()),
  auditDecisionAction: async () => {},
  toOwnerDecision: (r: Record<string, unknown>) => ({ id: r.id, status: r.status }),
}))
vi.mock('@/lib/connectors/broker', () => ({
  executeApprovedConnectorCall: async (businessId: string, id: string, userId: string | null) => {
    h.executed.push({ businessId, id, userId })
    return { status: 'ok', tool: 'gmail_send', connector: 'gmail', source: 'external:gmail', untrusted: true, note: '', data: { sent: true } }
  },
}))

const { POST } = await import('./route')
const post = async (body: unknown) => {
  const res = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('https://ariaos.site/api/owner/decisions', { method: 'POST', body: JSON.stringify(body) }))
  return { status: res.status, json: await res.json() as Record<string, unknown> }
}
const BIZ = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  h.executed = []
  h.row = { id: 'dec-1', business_id: BIZ, kind: 'connector_write', status: 'pending', domain: 'growth', created_at: new Date().toISOString(), requires_stepup: false, action_data: {} }
})

describe('owner/decisions — connector execute hook', () => {
  it('approving a connector proposal runs it through the broker and reports the outcome', async () => {
    const r = await post({ business_id: BIZ, id: 'dec-1', action: 'approve' })
    expect(r.status).toBe(200)
    expect(h.executed).toEqual([{ businessId: BIZ, id: 'dec-1', userId: 'owner-1' }])
    expect(r.json.connector_result).toEqual({ status: 'done', data: { sent: true } })
  })
  it('declining it never reaches the broker', async () => {
    const r = await post({ business_id: BIZ, id: 'dec-1', action: 'decline' })
    expect(r.status).toBe(200)
    expect(h.executed).toHaveLength(0)
    expect(r.json.connector_result).toBeUndefined()
  })
  it('approving any other kind is unchanged: no broker call, no new field', async () => {
    h.row = { ...h.row!, kind: 'purchase_order' }
    const r = await post({ business_id: BIZ, id: 'dec-1', action: 'approve' })
    expect(h.executed).toHaveLength(0)
    expect(r.json.connector_result).toBeUndefined()
  })
})

describe('S5-2 — a yes to something that has since changed', () => {
  it('is not carried out, and comes back with what it says now; the same yes to what it says now goes through', async () => {
    const { decisionPrint } = await import('@/lib/decisions/exact')
    const seen = decisionPrint(h.row!)
    h.row = { ...h.row!, action_data: { input: { to: 'someone else' } } }
    const r = await post({ business_id: BIZ, id: 'dec-1', action: 'approve', shown: seen })
    expect([r.status, r.json.changed, h.executed.length]).toEqual([409, true, 0])
    expect((await post({ business_id: BIZ, id: 'dec-1', action: 'decline', shown: seen })).status).toBe(200)
    expect((await post({ business_id: BIZ, id: 'dec-1', action: 'approve', shown: decisionPrint(h.row) })).status).toBe(200)
    expect(h.executed).toHaveLength(1)
  })
})
