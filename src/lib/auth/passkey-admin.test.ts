import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ result: { data: [] as unknown, error: null as unknown }, opts: null as unknown }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: (_u: string, _k: string, opts: unknown) => {
    h.opts = opts
    return { auth: { admin: { passkey: { listPasskeys: async () => h.result, deletePasskey: async () => ({ error: null }) } } } }
  },
}))

import { listUserPasskeys } from './passkey-admin'

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'srv'
})

describe('listUserPasskeys', () => {
  it('opts the admin client into experimental passkeys and never persists a session', async () => {
    h.result = { data: [{ id: 'a' }], error: null }
    expect((await listUserPasskeys('u')).passkeys).toHaveLength(1)
    expect(h.opts).toMatchObject({ auth: { persistSession: false, experimental: { passkey: true } } })
  })
  it('passkey_disabled → zero passkeys, disabled, NOT an error (none can sign in either)', async () => {
    h.result = { data: null, error: { code: 'passkey_disabled', message: 'off' } }
    expect(await listUserPasskeys('u')).toEqual({ passkeys: [], disabled: true, error: null })
  })
  it('any other error is surfaced, never treated as "no passkeys"', async () => {
    h.result = { data: null, error: { code: 'unexpected_failure', message: 'down' } }
    const r = await listUserPasskeys('u')
    expect(r.error).toBe('down')
    expect(r.disabled).toBe(false)
  })
})
