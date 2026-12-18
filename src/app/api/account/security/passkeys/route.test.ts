// AUTH-HARDEN-1 P2 — passkey removal is a step-up action and owner-scoped.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  passkeys: [] as Array<{ id: string }>,
  listError: null as string | null,
  deleted: [] as Array<{ userId: string; id: string }>,
  audits: [] as Array<Record<string, unknown>>,
  validToken: 'good-token',
}))

vi.mock('@/lib/api/with-error-capture', () => ({
  withBusinessContext: (_n: string, fn: (req: Request, ctx: unknown, biz: unknown) => unknown) =>
    (req: Request) => fn(req, {}, { userId: 'owner-1', businessId: 'biz-1', supabase: {} }),
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
vi.mock('@/lib/audit', () => ({ logAuditEvent: async (_c: unknown, p: Record<string, unknown>) => { h.audits.push(p); return { error: null } } }))
vi.mock('@/lib/auth/passkey-admin', () => ({
  listUserPasskeys: async () => ({ passkeys: h.passkeys, disabled: false, error: h.listError }),
  deleteUserPasskey: async (userId: string, id: string) => { h.deleted.push({ userId, id }); return { error: null } },
}))
vi.mock('@/lib/owner-app/decisions', () => ({
  verifyStepupToken: (t: string, uid: string) => t === h.validToken && uid === 'owner-1',
}))

import { DELETE, POST } from './route'

const ID = '11111111-2222-3333-4444-555555555555'
const del = (headers: Record<string, string> = {}, id = ID) =>
  (DELETE as unknown as (r: Request) => Promise<Response>)(new Request(`https://ariaos.site/api/account/security/passkeys?id=${id}`, { method: 'DELETE', headers }))

beforeEach(() => { h.passkeys = [{ id: ID }]; h.listError = null; h.deleted = []; h.audits = [] })

describe('DELETE /api/account/security/passkeys', () => {
  it('without a step-up token → 428 step_up_required, nothing deleted', async () => {
    const res = await del()
    expect(res.status).toBe(428)
    expect(await res.json()).toEqual({ error: 'step_up_required' })
    expect(h.deleted).toEqual([])
  })
  it('with a forged/stale token → 428', async () => {
    expect((await del({ 'x-aria-stepup': 'nope' })).status).toBe(428)
    expect(h.deleted).toEqual([])
  })
  it('with a valid token → deletes the caller\'s own passkey and logs it', async () => {
    const res = await del({ 'x-aria-stepup': 'good-token' })
    expect(res.status).toBe(200)
    expect(h.deleted).toEqual([{ userId: 'owner-1', id: ID }])
    expect(h.audits[0]).toMatchObject({ action: 'security.passkey_changed', metadata: { change: 'removed', passkeys: 0 } })
  })
  it('a passkey that is not the caller\'s → 404, nothing deleted', async () => {
    h.passkeys = [{ id: '99999999-2222-3333-4444-555555555555' }]
    expect((await del({ 'x-aria-stepup': 'good-token' })).status).toBe(404)
    expect(h.deleted).toEqual([])
  })
  it('lookup failure → 502, never a blind delete', async () => {
    h.listError = 'boom'
    expect((await del({ 'x-aria-stepup': 'good-token' })).status).toBe(502)
    expect(h.deleted).toEqual([])
  })
})

describe('POST /api/account/security/passkeys', () => {
  it('logs the server-read count', async () => {
    h.passkeys = [{ id: ID }, { id: 'x' }]
    const res = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('https://ariaos.site/x', { method: 'POST' }))
    expect(res.status).toBe(200)
    expect(h.audits[0]).toMatchObject({ action: 'security.passkey_changed', metadata: { passkeys: 2 } })
  })
})
