// AUTH-HARDEN-1 P5 — "Not me": sign out every OTHER device, close only THIS business's pending
// sign-in card, log it, send the owner to change password.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  scopes: [] as string[],
  signOutError: null as unknown,
  filters: [] as Array<[string, unknown]>,
  updates: [] as Array<Record<string, unknown>>,
  updatedRows: [{ id: 'd' }] as unknown[],
  audits: [] as Array<Record<string, unknown>>,
}))

vi.mock('@/lib/api/with-error-capture', () => ({
  withBusinessContext: (_n: string, fn: (req: Request, ctx: unknown, biz: unknown) => unknown) =>
    (req: Request) => fn(req, {}, {
      userId: 'owner-1', businessId: 'biz-1',
      supabase: { auth: { signOut: async ({ scope }: { scope: string }) => { h.scopes.push(scope); return { error: h.signOutError } } } },
    }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => {
      const q: Record<string, unknown> = {}
      q.update = (u: Record<string, unknown>) => { h.updates.push(u); return q }
      q.eq = (c: string, v: unknown) => { h.filters.push([c, v]); return q }
      q.select = async () => ({ data: h.updatedRows, error: null })
      return q
    },
  },
}))
vi.mock('@/lib/audit', () => ({ logAuditEvent: async (_c: unknown, p: Record<string, unknown>) => { h.audits.push(p); return { error: null } } }))

import { POST } from './route'

const D = '33333333-3333-4333-8333-333333333333'
const post = async (body: unknown) => {
  const res = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('https://ariaos.site/api/security/not-me', { method: 'POST', body: JSON.stringify(body) }))
  return { status: res.status, json: await res.json() }
}

beforeEach(() => { h.scopes = []; h.signOutError = null; h.filters = []; h.updates = []; h.updatedRows = [{ id: D }]; h.audits = [] })

describe('POST /api/security/not-me', () => {
  it('signs out OTHER sessions (never this one), closes the card, logs, and sends to change password', async () => {
    const r = await post({ decision_id: D })
    expect(r.status).toBe(200)
    expect(h.scopes).toEqual(['others'])
    expect(h.updates).toEqual([{ status: 'rejected' }])
    expect(h.filters).toEqual(expect.arrayContaining([['id', D], ['business_id', 'biz-1'], ['kind', 'security_new_sign_in'], ['status', 'pending']]))
    expect(r.json).toEqual({ ok: true, card_closed: true, next: '/profile?not_me=1#password' })
    expect(h.audits[0]).toMatchObject({ action: 'security.not_me', businessId: 'biz-1' })
  })
  it('works without a card id (from Account security)', async () => {
    const r = await post({})
    expect(r.status).toBe(200)
    expect(h.updates).toEqual([])
  })
  it('if the sign-out fails, says so — never claims the devices are out', async () => {
    h.signOutError = { message: 'down' }
    expect((await post({ decision_id: D })).status).toBe(502)
    expect(h.audits).toEqual([])
  })
  it('a malformed card id is rejected before anything happens', async () => {
    expect((await post({ decision_id: 'nope' })).status).toBe(400)
    expect(h.scopes).toEqual([])
  })
})
