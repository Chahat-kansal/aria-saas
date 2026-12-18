import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  rpc: {} as Record<string, { data: unknown; error: unknown }>,
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  signOutScopes: [] as string[],
  token: '',
}))

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }),
      getSession: async () => ({ data: { session: { access_token: h.token } }, error: null }),
      signOut: async ({ scope }: { scope: string }) => { h.signOutScopes.push(scope); return { error: null } },
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    rpc: async (fn: string, args: Record<string, unknown>) => { h.rpcCalls.push({ fn, args }); return h.rpc[fn] },
    from: () => {
      const q: Record<string, unknown> = {}
      for (const k of ['select', 'eq', 'gte', 'order']) q[k] = () => q
      q.limit = async () => ({ data: [], error: null })
      return q
    },
  },
}))
vi.mock('@/lib/audit', () => ({ logAuditEvent: async () => ({ error: null }) }))
vi.mock('@/lib/community/resolveOwnerBusinessId', () => ({ resolveOwnerBusinessId: async () => 'biz-1' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

import { GET, POST, DELETE } from './route'

function jwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${b64({ alg: 'HS256' })}.${b64(payload)}.sig`
}
const CUR = '11111111-1111-1111-1111-111111111111'
const OTHER = '22222222-2222-2222-2222-222222222222'
const call = async (fn: unknown, url = 'https://ariaos.site/api/account/security/sessions', method = 'GET') =>
  (fn as (r: Request) => Promise<Response>)(new Request(url, { method }))

beforeEach(() => { h.rpc = {}; h.rpcCalls = []; h.signOutScopes = []; h.token = jwt({ session_id: CUR }) })

describe('sessions route', () => {
  it('GET uses the caller\'s OWN user id — never one from the request', async () => {
    h.rpc.aria_list_user_sessions = { data: [], error: null }
    await call(GET, `https://ariaos.site/api/account/security/sessions?user_id=victim`)
    expect(h.rpcCalls[0]).toEqual({ fn: 'aria_list_user_sessions', args: { p_user_id: 'owner-1' } })
  })
  it('GET falls back to sightings (labelled) when the DDL is not applied', async () => {
    h.rpc.aria_list_user_sessions = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }
    const res = await call(GET)
    expect(await res.json()).toEqual({ source: 'sightings', devices: [] })
  })
  it('GET real failure → 502, not an empty "no devices" list', async () => {
    h.rpc.aria_list_user_sessions = { data: null, error: { code: '42501', message: 'denied' } }
    expect((await call(GET)).status).toBe(502)
  })
  it('POST signs out OTHERS only (keeps this session)', async () => {
    expect((await call(POST, undefined, 'POST')).status).toBe(200)
    expect(h.signOutScopes).toEqual(['others'])
  })
  it('DELETE refuses the current session and needs the DDL', async () => {
    expect((await call(DELETE, `https://ariaos.site/x?id=${CUR}`, 'DELETE')).status).toBe(400)
    h.rpc.aria_revoke_user_session = { data: null, error: { code: 'PGRST202', message: 'x' } }
    expect((await call(DELETE, `https://ariaos.site/x?id=${OTHER}`, 'DELETE')).status).toBe(501)
  })
  it('DELETE revokes one session of THIS user; 0 rows → 404', async () => {
    h.rpc.aria_revoke_user_session = { data: 1, error: null }
    expect((await call(DELETE, `https://ariaos.site/x?id=${OTHER}`, 'DELETE')).status).toBe(200)
    expect(h.rpcCalls.at(-1)).toEqual({ fn: 'aria_revoke_user_session', args: { p_user_id: 'owner-1', p_session_id: OTHER } })
    h.rpc.aria_revoke_user_session = { data: 0, error: null }
    expect((await call(DELETE, `https://ariaos.site/x?id=${OTHER}`, 'DELETE')).status).toBe(404)
  })
})
