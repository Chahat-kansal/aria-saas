// STALL-1 — one stuck connection to Supabase must not hold a page for 25 seconds, open it unchecked, or look like being signed out.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = { mode: 'out' as 'out' | 'in' | 'stuck' | 'dead', label: 'none' as 'none' | 'stuck' | 'ended', fetch: null as null | typeof fetch }
vi.mock('@supabase/ssr', () => ({
  createServerClient: (_u: string, _k: string, o: { global?: { fetch?: typeof fetch } }) => {
    const own = o.global?.fetch ?? null; state.fetch = own
    return {
      auth: {
        getUser: async () => {
          if (state.mode === 'stuck') return new Promise(() => {})
          if (state.mode === 'dead') { await state.fetch!('https://x.supabase.co/auth/v1/user').catch(() => null); return { data: { user: null }, error: { name: 'AuthRetryableFetchError' } } }
          return { data: { user: state.mode === 'in' ? { id: 'u1', factors: [] } : null }, error: null }
        },
        getSession: async () => ({ data: { session: null }, error: null }),
      },
      from: () => { const q: Record<string, unknown> = {}; for (const k of ['select', 'eq', 'limit', 'order']) q[k] = () => q; q.maybeSingle = async () => {
        if (state.label === 'ended') return { data: { id: 'b1', business_id: 'b1', subscription_status: 'trial', trial_ends_at: '2020-01-01' }, error: null }
        if (state.label === 'stuck') return own!('https://x.supabase.co/rest/v1/businesses').then(() => ({ data: null, error: null }), () => ({ data: null, error: { message: 'aborted' } }))
        return { data: null, error: null }
      }; return q },
    }
  },
}))
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: async () => ({ ok: true, reset: 0 }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
import { middleware } from './middleware'
import { briefFetch, patientFetch } from './lib/auth/patient-fetch'

const go = (path: string) => middleware(new NextRequest(new URL(path, 'https://ariaos.site')))
beforeEach(() => { state.label = 'none'; process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co'; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'; vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('a stuck sign-in check', () => {
  it('signed out still goes to the login page, and signed in still gets the page', async () => {
    state.mode = 'out'; expect(new URL((await go('/dashboard')).headers.get('location')!).pathname).toBe('/login')
    state.mode = 'in'; const r = await go('/dashboard'); expect(r.status).toBe(200); expect(r.headers.get('location')).toBeNull()
  })
  it.each(['/dashboard/ask-aria', '/admin', '/owner', '/settings'])('%s: no answer at all gives a page that tries again, in 18 seconds, never the page itself', async path => {
    vi.useFakeTimers(); state.mode = 'stuck'
    const p = go(path); await vi.advanceTimersByTimeAsync(18_001); const r = await p
    expect(r.status).toBe(503); expect(r.headers.get('location')).toBeNull(); expect(r.headers.get('cache-control')).toBe('no-store'); expect(await r.text()).toContain('not been signed out')
  })
  it('a check that failed twice is not "signed out"', async () => {
    state.mode = 'dead'; const ask = vi.fn(async () => { throw new Error('stuck') }); vi.stubGlobal('fetch', ask)
    for (const path of ['/dashboard', '/owner']) expect((await go(path)).status).toBe(503)
    expect(ask).toHaveBeenCalledTimes(4)
  })
  it('the till and the login page open anyway', async () => {
    vi.useFakeTimers(); state.mode = 'stuck'
    for (const path of ['/pos/terminal', '/login', '/']) { const p = go(path); await vi.advanceTimersByTimeAsync(18_001); expect((await p).status).toBe(200) }
  })
})

describe('STALL-2: the trial label', () => {
  const hang = (_: unknown, i?: RequestInit) => new Promise<Response>((_ok, no) => { if (i!.signal!.aborted) return no(i!.signal!.reason); i!.signal!.addEventListener('abort', () => no(i!.signal!.reason)) })
  it('a full database does not keep a checked person out: the page opens without the label', async () => {
    state.mode = 'in'; state.label = 'stuck'; const ask = vi.fn(hang); vi.stubGlobal('fetch', ask)
    const began = Date.now(), r = await go('/dashboard/approvals')
    expect(r.status).toBe(200); expect(r.headers.get('location')).toBeNull(); expect(r.headers.get('x-trial-expired')).toBeNull()
    expect(Date.now() - began).toBeLessThan(4_000); expect(ask.mock.calls.length).toBeLessThanOrEqual(2)
  }, 20_000)
  it('the label is still there when the database answers', async () => {
    state.mode = 'in'; state.label = 'ended'; expect((await go('/dashboard')).headers.get('x-trial-expired')).toBe('1')
  })
  it('a full database still never opens a page whose check failed', async () => {
    state.mode = 'dead'; state.label = 'stuck'; vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('stuck') }))
    expect((await go('/dashboard/approvals')).status).toBe(503)
  })
  it('a new token is never cut short by it', async () => {
    const w = { slow: false }, f = briefFetch(w, ((_u: unknown, i?: RequestInit) => new Promise<Response>((ok, no) => { i!.signal!.addEventListener('abort', () => no(new Error('cut'))); setTimeout(() => ok(new Response('token')), 60) })) as typeof fetch, 10)
    expect(await (await f('https://x', { method: 'POST' })).text()).toBe('token')
    await expect(f('https://x')).rejects.toThrow('cut'); expect(w.slow).toBe(false)
  })
})

describe('asking', () => {
  const hang = (_: unknown, i?: RequestInit) => new Promise<Response>((_ok, no) => i!.signal!.addEventListener('abort', () => no(i!.signal!.reason)))
  it('a stuck read is dropped and asked once more; the second answer counts', async () => {
    const w = { slow: false }; let n = 0
    const f = patientFetch(w, ((u: unknown, i?: RequestInit) => ++n === 1 ? hang(u, i) : Promise.resolve(new Response('ok'))) as typeof fetch, 20, 20)
    expect(await (await f('https://x')).text()).toBe('ok'); expect(w.slow).toBe(false); expect(n).toBe(2)
  })
  it('a new token is asked for once only', async () => {
    const w = { slow: false }; let n = 0
    const f = patientFetch(w, ((u: unknown, i?: RequestInit) => { n++; return hang(u, i) }) as typeof fetch, 20, 20)
    await expect(f('https://x', { method: 'POST' })).rejects.toBeTruthy(); expect(w.slow).toBe(true); expect(n).toBe(1)
  })
})

describe('TILL-STALL: a sale', () => {
  const hang = (_: unknown, i?: RequestInit) => new Promise<Response>((_ok, no) => { if (i!.signal!.aborted) return no(i!.signal!.reason); i!.signal!.addEventListener('abort', () => no(i!.signal!.reason)) })
  it.each(['/api/pos/sale', '/pos/terminal'])('%s is not held by the plan check when the database is full', async path => {
    state.mode = 'in'; state.label = 'stuck'; vi.stubGlobal('fetch', vi.fn(hang))
    const began = Date.now(), r = await go(path); expect(r.status).toBe(200); expect(Date.now() - began).toBeLessThan(4_000)
  }, 30_000)
  it('a plan that has run out still stops it', async () => {
    state.mode = 'in'; state.label = 'ended'; expect((await go('/api/pos/sale')).status).toBe(402); expect(new URL((await go('/pos/terminal')).headers.get('location')!).pathname).toBe('/billing')
  })
})
