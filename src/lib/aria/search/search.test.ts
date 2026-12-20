import { describe, it, expect, vi } from 'vitest'
import { parseSearchResponse, parseFetchResponse, serverToolCostMicros } from './anthropic'
import { resolveSearchConfig, urlAllowedByDomainRules, parseDomainList } from './config'
import { runWebSearch, runFetchTool, type SpendGate } from './index'
import type { AiCallRow } from '@/lib/aria/log-ai-call'

/**
 * PARITY-RESEARCH P1 — the search provider layer, driven end to end with a FAKE fetch, a fake cap and
 * a fake ledger. No network, no key, no spend (vitest.setup.ts also blocks provider hosts).
 * The recorded response below has the exact block shapes from Anthropic's web-search-tool docs
 * (read 20 Dec 2026): server_tool_use → web_search_tool_result[web_search_result…] → text with
 * web_search_result_location citations, and usage.server_tool_use.web_search_requests.
 */

const RECORDED_SEARCH = {
  model: 'claude-haiku-4-5-20251001',
  stop_reason: 'end_turn',
  content: [
    { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'hospitality award casual rate 2026' } },
    {
      type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [
        { type: 'web_search_result', url: 'https://www.fairwork.gov.au/pay-guides', title: 'Pay guides - Fair Work', encrypted_content: 'enc1', page_age: 'July 1, 2026' },
        { type: 'web_search_result', url: 'https://example.com.au/blog', title: 'Blog', encrypted_content: 'enc2' },
      ],
    },
    {
      type: 'text', text: 'The casual level 2 rate is $31.20 an hour from 1 July 2026.',
      citations: [{ type: 'web_search_result_location', url: 'https://www.fairwork.gov.au/pay-guides', title: 'Pay guides - Fair Work', encrypted_index: 'x', cited_text: 'Level 2 casual: $31.20 per hour' }],
    },
  ],
  usage: { input_tokens: 4000, output_tokens: 200, server_tool_use: { web_search_requests: 1 } },
}

function fakeFetch(json: unknown, status = 200) {
  const calls: Array<{ url: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
  const f = vi.fn(async (url: string, init: { body: string; headers: Record<string, string> }) => {
    calls.push({ url: String(url), body: JSON.parse(init.body), headers: init.headers })
    return new Response(JSON.stringify(json), { status })
  }) as unknown as typeof fetch
  return { f, calls }
}

function fakeSpend(opts: { allowed?: boolean; reason?: string; today?: number | null } = {}) {
  const tracked: number[] = []
  const gate: SpendGate = {
    check: async () => ({ allowed: opts.allowed ?? true, reason: opts.reason, searchesToday: opts.today ?? 0 }),
    track: async (_b, cents) => { tracked.push(cents) },
  }
  return { gate, tracked }
}

function fakeLog() {
  const rows: AiCallRow[] = []
  return { rows, log: async (r: AiCallRow) => { rows.push(r); return true } }
}

const ENV = { ANTHROPIC_API_KEY: 'test-key-not-real' }
const BID = 'ff5055a0-c351-4ada-817a-1804961035f3'

describe('parseSearchResponse — the recorded response becomes results, snippets and a bill', () => {
  it('reads results, takes each snippet from what the model QUOTED, and the billed count from usage', () => {
    const p = parseSearchResponse(RECORDED_SEARCH)
    expect(p.results.map(r => r.url)).toEqual(['https://www.fairwork.gov.au/pay-guides', 'https://example.com.au/blog'])
    expect(p.results[0].snippet).toBe('Level 2 casual: $31.20 per hour')
    expect(p.results[0].published_date).toBe('July 1, 2026')
    // a page the model did not quote has an honest blank, not an invented summary
    expect(p.results[1].snippet).toBe('')
    expect(p.citations).toHaveLength(1)
    expect(p.searchesBilled).toBe(1)
    expect(p.toolError).toBeNull()
  })

  it('an error block is a tool error, and a failed search is not billed', () => {
    const p = parseSearchResponse({ content: [{ type: 'web_search_tool_result', tool_use_id: 's', content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' } }] })
    expect(p.toolError).toBe('max_uses_exceeded')
    expect(p.searchesBilled).toBe(0)
  })

  it('cost = tokens at the model rate + US$0.01 per search, in micro-dollars; unknown model → null', () => {
    // Haiku 4.5 $1/$5 per M: 4000 in = 4000 µ$, 200 out = 1000 µ$, 1 search = 10000 µ$
    expect(serverToolCostMicros('claude-haiku-4-5-20251001', { inputTokens: 4000, outputTokens: 200, searches: 1 })).toBe(15_000)
    expect(serverToolCostMicros('no-such-model', { inputTokens: 1, outputTokens: 1 })).toBeNull()
  })
})

describe('config — provider by env, one domain list, junk reported not ignored', () => {
  it('Anthropic is the default when its key is set; Tavily only when it is the only key; else none', () => {
    expect(resolveSearchConfig({ ANTHROPIC_API_KEY: 'k', TAVILY_API_KEY: 't' }).provider).toBe('anthropic')
    expect(resolveSearchConfig({ TAVILY_API_KEY: 't' }).provider).toBe('tavily')
    expect(resolveSearchConfig({}).provider).toBe('none')
    expect(resolveSearchConfig({ ANTHROPIC_API_KEY: 'k', ARIA_SEARCH_PROVIDER: 'tavily' }).provider).toBe('tavily')
  })
  it('both lists set → the allow-list wins and a warning says so (the API 400s on both)', () => {
    const c = resolveSearchConfig({ ARIA_SEARCH_ALLOWED_DOMAINS: 'https://www.FairWork.gov.au/', ARIA_SEARCH_BLOCKED_DOMAINS: 'spam.com' })
    expect(c.allowedDomains).toEqual(['www.fairwork.gov.au'])
    expect(c.blockedDomains).toEqual([])
    expect(c.warnings.join(' ')).toMatch(/allow-list/)
  })
  it('a model outside the RULE 8 list falls back to Haiku 4.5 with a warning', () => {
    const c = resolveSearchConfig({ ARIA_SEARCH_MODEL: 'some-unlisted-model' })
    expect(c.model).toBe('claude-haiku-4-5-20251001')
    expect(c.warnings.length).toBe(1)
  })
  it('domain rules match subdomains and paths; junk entries are dropped', () => {
    expect(parseDomainList('a b, ,example.com')).toEqual(['example.com'])
    expect(urlAllowedByDomainRules('https://shop.example.com/x', { allowedDomains: ['example.com'], blockedDomains: [] })).toBe(true)
    expect(urlAllowedByDomainRules('https://evil.com/x', { allowedDomains: ['example.com'], blockedDomains: [] })).toBe(false)
    expect(urlAllowedByDomainRules('https://spam.com/a', { allowedDomains: [], blockedDomains: ['spam.com'] })).toBe(false)
  })
})

describe('runWebSearch — cap first, one ledger row per search, real cost', () => {
  it('sends web_search_20260318 with max_uses 1 and allowed_callers ["direct"], and logs search:web with micros', async () => {
    const { f, calls } = fakeFetch(RECORDED_SEARCH)
    const { gate, tracked } = fakeSpend()
    const { rows, log } = fakeLog()
    const out = await runWebSearch({ businessId: BID, query: 'hospitality award casual rate 2026' }, { env: ENV, fetchImpl: f, spend: gate, log })

    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages')
    const tool = (calls[0].body.tools as Array<Record<string, unknown>>)[0]
    expect(tool).toMatchObject({ type: 'web_search_20260318', name: 'web_search', max_uses: 1, allowed_callers: ['direct'] })
    expect(tool.user_location).toMatchObject({ type: 'approximate', country: 'AU' })
    expect(calls[0].body.model).toBe('claude-haiku-4-5-20251001')

    expect('results' in out && out.results[0].url).toBe('https://www.fairwork.gov.au/pay-guides')
    expect('source' in out && out.source).toBe('web')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ role: 'search', provider: 'anthropic', cost_tag: 'search:web', search_units: 1, cost_usd_micros: 15_000, cost_usd_cents: 2, success: true })
    expect(String(rows[0].cost_tag)).toMatch(/^[a-z0-9][a-z0-9_:.-]{0,63}$/)
    expect(tracked).toEqual([2])
  })

  it('CAP — a spent plan limit makes NO paid call and says "Search limit reached" in plain words', async () => {
    const { f, calls } = fakeFetch(RECORDED_SEARCH)
    const { gate, tracked } = fakeSpend({ allowed: false, reason: 'Daily web search limit reached (30/day on starter plan).' })
    const { rows, log } = fakeLog()
    const out = await runWebSearch({ businessId: BID, query: 'x' }, { env: ENV, fetchImpl: f, spend: gate, log })
    expect(calls).toHaveLength(0)
    expect('limit_reached' in out && out.limit_reached).toBe(true)
    expect('error' in out && out.error).toMatch(/^Search limit reached for today/)
    expect('error' in out && out.error).toMatch(/30\/day on starter plan/)
    expect(tracked).toEqual([])
    expect(rows[0]).toMatchObject({ success: false, cost_usd_micros: 0, search_units: 0, cost_tag: 'search:web' })
  })

  it('CAP — ARIA_SEARCH_DAILY_CAP is a second ceiling under the plan limit', async () => {
    const { f, calls } = fakeFetch(RECORDED_SEARCH)
    const { gate } = fakeSpend({ allowed: true, today: 5 })
    const out = await runWebSearch({ businessId: BID, query: 'x' }, { env: { ...ENV, ARIA_SEARCH_DAILY_CAP: '5' }, fetchImpl: f, spend: gate, log: fakeLog().log })
    expect(calls).toHaveLength(0)
    expect('limit_reached' in out && out.limit_reached).toBe(true)
    const under = await runWebSearch({ businessId: BID, query: 'x' }, { env: { ...ENV, ARIA_SEARCH_DAILY_CAP: '6' }, fetchImpl: f, spend: gate, log: fakeLog().log })
    expect('results' in under).toBe(true)
  })

  it('not connected → says so, makes no call', async () => {
    const { f, calls } = fakeFetch(RECORDED_SEARCH)
    const out = await runWebSearch({ businessId: BID, query: 'x' }, { env: {}, fetchImpl: f, spend: fakeSpend().gate, log: fakeLog().log })
    expect(calls).toHaveLength(0)
    expect('not_configured' in out && out.not_configured).toBe(true)
  })

  it('Tavily is kept: the same request it always made, cost logged as UNKNOWN (null), not 0', async () => {
    const { f, calls } = fakeFetch({ results: [{ title: 'T', url: 'https://t.example/a', content: 'c'.repeat(900), published_date: '2026-01-01' }] })
    const { rows, log } = fakeLog()
    const out = await runWebSearch({ businessId: BID, query: 'q', searchDepth: 'advanced' }, { env: { TAVILY_API_KEY: 'tv' }, fetchImpl: f, spend: fakeSpend().gate, log })
    expect(calls[0].url).toBe('https://api.tavily.com/search')
    expect(calls[0].body).toEqual({ api_key: 'tv', query: 'q', search_depth: 'advanced', max_results: 5 })
    expect('results' in out && out.results[0].snippet.length).toBe(600)
    expect(rows[0]).toMatchObject({ provider: 'tavily', cost_usd_micros: null, cost_usd_cents: null, cost_tag: 'search:web', search_units: 1 })
  })

  it('a transport failure is logged as unknown cost and reported, never an empty result', async () => {
    const { f } = fakeFetch({ error: 'overloaded' }, 529)
    const { rows, log } = fakeLog()
    const out = await runWebSearch({ businessId: BID, query: 'x' }, { env: ENV, fetchImpl: f, spend: fakeSpend().gate, log })
    expect('error' in out && out.error).toMatch(/Web search failed/)
    expect(rows[0]).toMatchObject({ success: false, cost_usd_micros: null })
  })
})

describe('runFetchTool — Anthropic web_fetch by default, the direct fetch kept', () => {
  const FETCHED = {
    content: [{ type: 'web_fetch_tool_result', tool_use_id: 's', content: { type: 'web_fetch_result', url: 'https://menu.example.com/', retrieved_at: '2026-12-20T00:00:00Z', content: { type: 'document', title: 'Menu', source: { type: 'text', media_type: 'text/plain', data: 'Flat white  $5.50\n\nLatte $5.80' } } } }],
    usage: { input_tokens: 3000, output_tokens: 3, server_tool_use: { web_fetch_requests: 1 } },
  }

  it('reads the page through web_fetch_20260318 and keeps the direct fetch result shape', async () => {
    const { f, calls } = fakeFetch(FETCHED)
    const direct = vi.fn(async () => ({ via: 'direct' }))
    const { rows, log } = fakeLog()
    const out = await runFetchTool({ url: 'https://menu.example.com/' }, BID, direct, { env: ENV, fetchImpl: f, log }) as Record<string, unknown>
    expect((calls[0].body.tools as Array<Record<string, unknown>>)[0]).toMatchObject({ type: 'web_fetch_20260318', max_uses: 1, allowed_callers: ['direct'], max_content_tokens: 4000 })
    // the URL is in the USER message — web_fetch refuses URLs that are only in the system prompt
    expect(JSON.stringify(calls[0].body.messages)).toContain('https://menu.example.com/')
    expect(out).toMatchObject({ url: 'https://menu.example.com/', content: 'Flat white $5.50 Latte $5.80', truncated: false, source: 'web' })
    expect(direct).not.toHaveBeenCalled()
    expect(rows[0]).toMatchObject({ cost_tag: 'search:fetch', search_units: 0, cost_usd_micros: 3015 })
  })

  it('links/tables extraction still uses the direct fetch', async () => {
    const { f, calls } = fakeFetch(FETCHED)
    const direct = vi.fn(async () => ({ via: 'direct' }))
    expect(await runFetchTool({ url: 'https://a.example.com', extract: 'links' }, BID, direct, { env: ENV, fetchImpl: f })).toEqual({ via: 'direct' })
    expect(calls).toHaveLength(0)
  })

  it('a refusal (robots.txt / private address) is NOT walked around by the direct fetch', async () => {
    const { f } = fakeFetch({ content: [{ type: 'web_fetch_tool_result', tool_use_id: 's', content: { type: 'web_fetch_tool_result_error', error_code: 'url_not_allowed' } }], usage: { input_tokens: 10, output_tokens: 1 } })
    const direct = vi.fn(async () => ({ via: 'direct' }))
    const out = await runFetchTool({ url: 'https://a.example.com' }, BID, direct, { env: ENV, fetchImpl: f, log: fakeLog().log }) as Record<string, unknown>
    expect(direct).not.toHaveBeenCalled()
    expect(out.blocked).toBe(true)
  })

  it('an Anthropic outage falls back to the direct fetch', async () => {
    const { f } = fakeFetch({}, 500)
    const direct = vi.fn(async () => ({ via: 'direct' }))
    expect(await runFetchTool({ url: 'https://a.example.com' }, BID, direct, { env: ENV, fetchImpl: f, log: fakeLog().log })).toEqual({ via: 'direct' })
  })

  it('a blocked domain is refused on the DIRECT path too', async () => {
    const direct = vi.fn(async () => ({ via: 'direct' }))
    const out = await runFetchTool({ url: 'https://spam.com/a', extract: 'links' }, BID, direct, { env: { ARIA_SEARCH_BLOCKED_DOMAINS: 'spam.com' } }) as Record<string, unknown>
    expect(direct).not.toHaveBeenCalled()
    expect(out.blocked_by_rules).toBe(true)
  })

  it('a PDF arrives base64: reported as fetched-without-text, not decoded into noise', () => {
    const p = parseFetchResponse({ content: [{ type: 'web_fetch_tool_result', content: { type: 'web_fetch_result', url: 'u', content: { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERi0x' } } } }] })
    expect(p.text).toBeNull()
    expect(p.mediaType).toBe('application/pdf')
  })
})
