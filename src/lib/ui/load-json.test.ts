import { describe, it, expect } from 'vitest'
import { loadJson } from './load-json'

const ok = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

describe('loadJson (FIX-MOBILE-2 — RULE 7: never swallow, never load forever)', () => {
  it('returns the body on success', async () => {
    expect(await loadJson<{ staff: number[] }>('/x', { fetchImpl: ok({ staff: [1] }) })).toEqual({ staff: [1] })
  })
  it('throws the server error on a non-OK response (was shown as an empty list)', async () => {
    await expect(loadJson('/x', { fetchImpl: ok({ error: 'permission denied' }, 500) })).rejects.toThrow('permission denied')
  })
  // Added after the first mutation check failed to fail: with only `{ error }` bodies, the later
  // body.error check masked a removed `!r.ok` branch. A non-OK reply with no error text must still throw.
  it('throws on a non-OK response with no error text (e.g. a 502 gateway page body {})', async () => {
    await expect(loadJson('/x', { fetchImpl: ok({ staff: [] }, 502) })).rejects.toThrow('Request failed (502)')
  })
  it('throws on a 200 that carries { error }', async () => {
    await expect(loadJson('/x', { fetchImpl: ok({ error: 'no business' }) })).rejects.toThrow('no business')
  })
  it('throws on an unreadable body', async () => {
    const f = (async () => new Response('<html>', { status: 200 })) as unknown as typeof fetch
    await expect(loadJson('/x', { fetchImpl: f, what: 'reports' })).rejects.toThrow('unreadable reply for reports')
  })
  it('times out instead of hanging', async () => {
    const hang = ((_u: string, init?: RequestInit) => new Promise((_res, rej) => {
      init?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    })) as unknown as typeof fetch
    await expect(loadJson('/x', { fetchImpl: hang, timeoutMs: 20, what: 'your team list' })).rejects.toThrow('Loading your team list took too long.')
  })
  it('reports a network failure', async () => {
    const down = (async () => { throw new TypeError('Failed to fetch') }) as unknown as typeof fetch
    await expect(loadJson('/x', { fetchImpl: down })).rejects.toThrow('Couldn’t reach the server')
  })
})
