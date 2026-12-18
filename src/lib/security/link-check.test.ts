import { describe, it, expect, vi } from 'vitest'
import { checkLink, checkLinks, extractUrls, MAX_LINKS_PER_CHECK, WEB_RISK_ENDPOINT } from './link-check'

const ok = (body: unknown) => vi.fn(async () => ({ ok: true, status: 200, json: async () => body }))

describe('extractUrls', () => {
  it('finds http, www and bare-domain links, dedupes, strips punctuation, skips email domains', () => {
    const u = extractUrls('Pay at https://commbank-secure.top/login. Or www.example.com, or auspost-fees.info! mail me at bob@supplier.com.au')
    expect(u).toEqual(['https://commbank-secure.top/login', 'http://www.example.com', 'http://auspost-fees.info'])
  })
})

describe('checkLink', () => {
  it('no key → not_connected, never safe, and never calls Google', async () => {
    const f = ok({})
    const r = await checkLink('https://x.com', { apiKey: '', fetchImpl: f })
    expect(r.status).toBe('not_connected')
    expect(r.note.toLowerCase()).not.toContain('safe')
    expect(f).not.toHaveBeenCalled()
  })

  it('a match → listed_threat with its threat types', async () => {
    const f = ok({ threat: { threatTypes: ['SOCIAL_ENGINEERING'], expireTime: 'x' } })
    const r = await checkLink('https://bad.example/x', { apiKey: 'k', fetchImpl: f })
    expect(r.status).toBe('listed_threat')
    expect(r.threatTypes).toEqual(['SOCIAL_ENGINEERING'])
    const called = (f.mock.calls[0] as unknown as [string])[0]
    expect(called.startsWith(WEB_RISK_ENDPOINT + '?threatTypes=MALWARE&threatTypes=SOCIAL_ENGINEERING&uri=')).toBe(true)
    expect(called).toContain(encodeURIComponent('https://bad.example/x'))
  })

  it('{} → not_listed, and the note says that is not a safety check', async () => {
    const r = await checkLink('https://fine.example', { apiKey: 'k', fetchImpl: ok({}) })
    expect(r.status).toBe('not_listed')
    expect(r.note).toContain('NOT a safety check')
  })

  it('HTTP error or throw → error, never not_listed', async () => {
    const bad = vi.fn(async () => ({ ok: false, status: 403, json: async () => ({}) }))
    expect((await checkLink('https://a.example', { apiKey: 'k', fetchImpl: bad })).status).toBe('error')
    const boom = vi.fn(async () => { throw new Error('net') })
    expect((await checkLink('https://a.example', { apiKey: 'k', fetchImpl: boom })).status).toBe('error')
  })

  it('caps links per check', async () => {
    const f = ok({})
    const urls = Array.from({ length: 9 }, (_, i) => `https://a${i}.example`)
    expect(await checkLinks(urls, { apiKey: 'k', fetchImpl: f })).toHaveLength(MAX_LINKS_PER_CHECK)
  })
})
