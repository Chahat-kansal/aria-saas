import { describe, it, expect, vi } from 'vitest'
import { applyForPartnership } from './partnership-apply'

// LIVE-REPAIR-4 C4 — the partnership application must carry the owner's name and email (the fields
// /api/contact requires — it 400'd every time without them), and a failed request must be reported
// as a failure, not "Application sent".
// MUTATION CHECK: drop `name,` and `email,` from the request body in partnership-apply.ts and the
// first test goes red; make the non-ok branch return { ok: true } and the second goes red.

const owner = { email: 'owner@sip.test', user_metadata: { full_name: 'Sam Owner' } }

describe('applyForPartnership', () => {
  it('sends the signed-in owner name and email that /api/contact requires', async () => {
    const f = vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
    const r = await applyForPartnership('Bidfood', owner, f as unknown as typeof fetch)
    expect(r).toEqual({ ok: true })
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/contact')
    const body = JSON.parse(String(init.body))
    expect(body.name).toBe('Sam Owner')
    expect(body.email).toBe('owner@sip.test')
    expect(body.message).toBe('User is applying for partnership with Bidfood.')
  })
  it('a rejected request is a failure with the server message', async () => {
    const f = vi.fn(async () => new Response('{"error":"Missing required fields"}', { status: 400 }))
    const r = await applyForPartnership('Bidfood', owner, f as unknown as typeof fetch)
    expect(r).toEqual({ ok: false, error: 'Missing required fields' })
  })
  it('a network failure is a failure', async () => {
    const f = vi.fn(async () => { throw new Error('offline') })
    expect((await applyForPartnership('Bidfood', owner, f as unknown as typeof fetch)).ok).toBe(false)
  })
  it('falls back to the email name when there is no profile name', async () => {
    const f = vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
    await applyForPartnership('Bidfood', { email: 'sam@sip.test', user_metadata: {} }, f as unknown as typeof fetch)
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(String(init.body)).name).toBe('sam')
  })
  it('no signed-in user sends nothing and fails', async () => {
    const f = vi.fn()
    expect((await applyForPartnership('Bidfood', null, f as unknown as typeof fetch)).ok).toBe(false)
    expect(f).not.toHaveBeenCalled()
  })
})
