// AUTH-HARDEN-1 P3 — the one step-up route: strong when enrolled, password only when nothing stronger.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  user: null as null | { id: string; email?: string; factors?: Array<{ status: string; factor_type: string }> },
  sessionToken: '',
  passkeys: [] as Array<{ id: string }>,
  pkError: null as string | null,
  passwordOk: true,
  proofUser: null as null | { id: string },
  signedOut: [] as string[],
  audits: [] as Array<Record<string, unknown>>,
}))

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: h.user }, error: null }),
      getSession: async () => ({ data: { session: h.sessionToken ? { access_token: h.sessionToken } : null }, error: null }),
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    auth: {
      getUser: async () => ({ data: { user: h.proofUser }, error: h.proofUser ? null : { message: 'bad' } }),
      admin: { signOut: async (t: string) => { h.signedOut.push(t); return { data: null, error: null } } },
    },
  },
}))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ auth: { signInWithPassword: async () => ({ error: h.passwordOk ? null : { message: 'nope' } }) } }),
}))
vi.mock('@/lib/auth/passkey-admin', () => ({
  listUserPasskeys: async () => ({ passkeys: h.passkeys, disabled: false, error: h.pkError }),
}))
vi.mock('@/lib/audit', () => ({ logAuditEvent: async (_c: unknown, p: Record<string, unknown>) => { h.audits.push(p); return { error: null } } }))
vi.mock('@/lib/community/resolveOwnerBusinessId', () => ({ resolveOwnerBusinessId: async () => 'biz-1' }))
vi.mock('@/lib/owner-app/decisions', () => ({ issueStepupToken: (uid: string) => `token-for-${uid}` }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

import { GET, POST } from './route'

const now = () => Math.floor(Date.now() / 1000)
function jwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${b64({ alg: 'HS256' })}.${b64(payload)}.sig`
}
const post = async (body: unknown) => {
  const res = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('https://ariaos.site/api/owner/decisions/stepup', { method: 'POST', body: JSON.stringify(body) }))
  return { status: res.status, json: await res.json() }
}
const TOTP = { status: 'verified', factor_type: 'totp' }

beforeEach(() => {
  h.user = { id: 'owner-1', email: 'o@example.com', factors: [] }
  h.sessionToken = ''; h.passkeys = []; h.pkError = null; h.passwordOk = true
  h.proofUser = null; h.signedOut = []; h.audits = []
})

describe('password — unchanged for accounts with nothing stronger', () => {
  it('right password → token (PH-1 behaviour preserved)', async () => {
    const r = await post({ password: 'pw' })
    expect(r.status).toBe(200)
    expect(r.json.stepup_token).toBe('token-for-owner-1')
    expect(h.audits[0]).toMatchObject({ action: 'security.step_up', metadata: { method: 'password' } })
  })
  it('wrong password → 401 invalid_credentials', async () => {
    h.passwordOk = false
    expect((await post({ password: 'x' })).status).toBe(401)
  })
  it('no password → 400 (same message as before)', async () => {
    expect(await post({})).toEqual({ status: 400, json: { error: 'password required' } })
  })
})

describe('password is REFUSED once a passkey or authenticator exists', () => {
  it('TOTP enrolled → 403 with methods [totp]', async () => {
    h.user!.factors = [TOTP]
    expect(await post({ password: 'pw' })).toEqual({ status: 403, json: { error: 'method_not_allowed', methods: ['totp'] } })
  })
  it('passkey enrolled → 403 with methods [passkey]', async () => {
    h.passkeys = [{ id: 'pk' }]
    expect((await post({ password: 'pw' })).json.methods).toEqual(['passkey'])
  })
})

describe('totp', () => {
  beforeEach(() => { h.user!.factors = [TOTP] })
  it('aal2 + TOTP within 10 min → token', async () => {
    h.sessionToken = jwt({ aal: 'aal2', amr: [{ method: 'totp', timestamp: now() - 20 }, { method: 'password', timestamp: now() - 9000 }] })
    expect((await post({ method: 'totp' })).status).toBe(200)
  })
  it('aal2 but TOTP from hours ago → 401 totp_not_recent', async () => {
    h.sessionToken = jwt({ aal: 'aal2', amr: [{ method: 'totp', timestamp: now() - 7200 }] })
    expect(await post({ method: 'totp' })).toEqual({ status: 401, json: { error: 'totp_not_recent' } })
  })
})

describe('passkey', () => {
  beforeEach(() => { h.passkeys = [{ id: 'pk' }] })
  it('fresh passkey proof for THIS user → token, and the proof session is revoked', async () => {
    const t = jwt({ amr: [{ method: 'passkey', timestamp: now() - 3 }] })
    h.proofUser = { id: 'owner-1' }
    const r = await post({ method: 'passkey', access_token: t })
    expect(r.status).toBe(200)
    expect(h.signedOut).toEqual([t])
  })
  it('a valid passkey for ANOTHER account → 401, and that session is revoked too', async () => {
    const t = jwt({ amr: [{ method: 'passkey', timestamp: now() }] })
    h.proofUser = { id: 'someone-else' }
    expect((await post({ method: 'passkey', access_token: t })).json).toEqual({ error: 'passkey_wrong_account' })
    expect(h.signedOut).toEqual([t])
  })
  it('a token from a PASSWORD sign-in is not a passkey proof → 401', async () => {
    h.proofUser = { id: 'owner-1' }
    const r = await post({ method: 'passkey', access_token: jwt({ amr: [{ method: 'password', timestamp: now() }] }) })
    expect(r).toEqual({ status: 401, json: { error: 'passkey_not_recent' } })
  })
  it('a token Supabase rejects → 401', async () => {
    expect((await post({ method: 'passkey', access_token: 'forged.token.x' })).status).toBe(401)
  })
})

describe('GET methods + degraded passkey lookup', () => {
  it('lists the methods this account may use', async () => {
    h.user!.factors = [TOTP]; h.passkeys = [{ id: 'pk' }]
    const res = await (GET as unknown as () => Promise<Response>)()
    expect(await res.json()).toEqual({ methods: ['passkey', 'totp'] })
  })
  it('passkey lookup failure → falls back to the pre-P3 behaviour (password) and logs it', async () => {
    h.pkError = 'upstream down'
    const r = await post({ password: 'pw' })
    expect(r.status).toBe(200)
    expect(h.audits[0]).toMatchObject({ metadata: { method: 'password', passkey_status_unknown: true } })
  })
})
