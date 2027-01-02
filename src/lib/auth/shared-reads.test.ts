import { describe, expect, it, vi } from 'vitest'
import { KEEP_MS, sharedReads } from './shared-reads'

const U = 'https://x.supabase.co/auth/v1/user', A = 'https://x.supabase.co/rest/v1/user_active_business?select=business_id'
const as = (t: string, method = 'GET') => ({ method, headers: { Authorization: 'Bearer ' + t } })
const make = (o: { gate?: boolean; join?: boolean } = {}, status = 200) => {
  let at = 0, n = 0
  const ask = vi.fn(async (_u: unknown, i?: RequestInit) => { n++; await new Promise(r => setTimeout(r, 2)); return new Response(JSON.stringify({ n, who: new Headers(i?.headers).get('authorization') }), { status, headers: { 'content-type': 'application/json' } }) })
  return { ask, pass: (ms: number) => { at += ms }, f: sharedReads(ask as unknown as typeof fetch, { ...o, now: () => at, store: new Map(), waiting: new Map() }) }
}

describe('CALM-1 — who is this, asked once', () => {
  it('twenty at once on one server are one question, and each gets the whole answer', async () => {
    const t = make({ join: true }), all = await Promise.all(Array.from({ length: 20 }, () => t.f(U, as('a')).then(r => r.json())))
    expect(t.ask).toHaveBeenCalledTimes(1); expect(all.every(x => x.who === 'Bearer a')).toBe(true)
  })
  it('two people never share an answer', async () => {
    const t = make({ join: true }), [a, b] = await Promise.all([t.f(U, as('a')), t.f(U, as('b'))])
    expect((await a.json()).who).toBe('Bearer a'); expect((await b.json()).who).toBe('Bearer b')
  })
  it('it is asked again after ten seconds', async () => {
    const t = make(); await t.f(U, as('a')); t.pass(KEEP_MS - 1); await t.f(U, as('a')); expect(t.ask).toHaveBeenCalledTimes(1)
    t.pass(1); await t.f(U, as('a')); expect(t.ask).toHaveBeenCalledTimes(2)
  })
  it('signing out, or changing the account, forgets it at once, for that person only', async () => {
    const t = make(); await t.f(U, as('a')); await t.f(U, as('b')); await t.f('https://x.supabase.co/auth/v1/logout', as('a', 'POST'))
    t.ask.mockClear(); await t.f(U, as('b')); expect(t.ask).toHaveBeenCalledTimes(0); await t.f(U, as('a')); expect(t.ask).toHaveBeenCalledTimes(1)
  })
  it('a refusal is never kept', async () => {
    const t = make({ join: true }, 401); expect((await t.f(U, as('a'))).status).toBe(401); await t.f(U, as('a')); expect(t.ask).toHaveBeenCalledTimes(2)
  })
  it('which shop is open is asked every time, except by the middleware for its plan gate', async () => {
    const t = make({ join: true }); await t.f(A, as('a')); await t.f(A, as('a')); expect(t.ask).toHaveBeenCalledTimes(2)
    const g = make({ gate: true }); await g.f(A, as('a')); await g.f(A, as('a')); expect(g.ask).toHaveBeenCalledTimes(1)
  })
  it('without a sign-in, and for any other read or write, nothing is kept', async () => {
    const t = make({ gate: true, join: true }); for (const [u, i] of [[U, { method: 'GET' }], ['https://x.supabase.co/rest/v1/pos_sales?select=*', as('a')], [A, as('a', 'PATCH')]] as const) { t.ask.mockClear(); await t.f(u, i); await t.f(u, i); expect(t.ask).toHaveBeenCalledTimes(2) }
  })
})
