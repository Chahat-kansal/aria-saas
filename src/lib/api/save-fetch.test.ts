import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API_ERROR_EVENT } from './client'
import { refusalText, saveFetch } from './save-fetch'

// PHONE-PASS P3 — a refused save has to be visible, and a dropped connection must not leave "Saving…" on screen.
describe('saveFetch', () => {
  let said: string[]
  beforeEach(() => {
    said = []
    const w = new EventTarget()
    w.addEventListener(API_ERROR_EVENT, e => said.push((e as CustomEvent).detail.message))
    vi.stubGlobal('window', w)
  })
  afterEach(() => vi.unstubAllGlobals())
  const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))

  it('a save that worked says nothing and hands the answer back unread', async () => {
    answer(200, { ok: 1 })
    const r = await saveFetch('/api/x', { method: 'POST' })
    expect(await r.json()).toEqual({ ok: 1 })
    expect(said).toEqual([])
  })
  it('a refusal is said once, and the caller can still read the body', async () => {
    answer(409, { error: 'This week already has a roster.' })
    const r = await saveFetch('/api/x', { method: 'POST' })
    expect(said).toEqual(['That was not saved: This week already has a roster.'])
    expect(r.ok).toBe(false)
    expect(await r.json()).toEqual({ error: 'This week already has a roster.' })
  })
  it('a dropped connection comes back as a failed answer, so the caller clears its busy label', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const r = await saveFetch('/api/x', { method: 'DELETE' })
    expect(r.ok).toBe(false)
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/connection dropped/)
  })
  it('a cancelled request is not a failure to report', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }) }))
    await expect(saveFetch('/api/x')).rejects.toThrow()
    expect(said).toEqual([])
  })
  it('never shows an owner a raw database error', () => {
    for (const raw of ['new row for relation "campaigns" violates check constraint', 'column staff_leave.x does not exist', "Could not find the 'foo' column of 'bar' in the schema cache"])
      expect(refusalText(400, raw)).not.toContain(raw)
    expect(refusalText(500, 'boom')).toMatch(/not saved/)
  })
})
