import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { wantsWebSearch, applyWebCitations, webSourcesFromToolCalls, numbersIn, webTurnFacts, type WebSource } from './web-answer'
import { webSourceLabel, webSourceHost } from './web-chip'
import type { ClassifiedIntent } from '@/lib/aria/ask/intent'
import type { AriaIntent } from '@/lib/aria/ask/aria-intent'

/**
 * PARITY-RESEARCH P2 — Ask's web mode: automatic web turns, citations as source chips, and web figures
 * never mixed into the owner's own figures.
 */

vi.mock('@/lib/aria/ask/intent', () => ({
  classifyIntent: async () => ({ type: 'question', complexity: 'complex', confidence: 'high' }) as unknown as ClassifiedIntent,
  detectOutputFormat: () => ({ wants_download: false, wants_chart: false, wants_table: false, wants_comparison: false }),
}))
vi.mock('@/lib/aria/ask/aria-intent', () => ({
  classifyAriaIntent: async () => ({ intent_type: 'analytical', comparison_period: null, routing_reason: 'r' }) as unknown as AriaIntent,
}))
vi.mock('@/lib/aria/ask/pipeline/anchors', async orig => ({
  ...(await orig<typeof import('@/lib/aria/ask/pipeline/anchors')>()),
  loadAnchorSet: async () => ({ figures: [], queries: [], emptyReason: 'stubbed' }),
}))

const FW: WebSource = { title: 'Pay guides - Fair Work', url: 'https://www.fairwork.gov.au/pay-guides', text: 'Level 2 casual: $31.20 per hour from 1 July 2026' }
const CAFE: WebSource = { title: 'Bean There menu', url: 'https://beanthere.example.com/menu', text: 'Flat white $5.80. Latte $6.10.' }

describe('wantsWebSearch — the outside world, not the till', () => {
  it.each([
    'what are competitors charging for a flat white in Fitzroy',
    'has my supplier put up their prices this month',
    'what are the new liquor licence rules in Victoria',
    "what's the weather this weekend",
    'what are the Fair Work award rates for a casual barista',
    'search the web for oat milk wholesale prices',
    'any events this weekend near the shop',
  ])('searches for: %s', q => expect(wantsWebSearch(q)).toBe(true))

  it.each([
    'how were sales this week',
    'what is my best selling product',
    'who is rostered on tomorrow',
    'what did I spend on stock last month',
  ])('does NOT search for a ledger question: %s', q => expect(wantsWebSearch(q)).toBe(false))
})

describe('applyWebCitations — web figures labelled, business figures never', () => {
  it('a web figure stated without a link gets its source appended', () => {
    const r = applyWebCitations('The casual level 2 rate is $31.20 an hour.', [FW], [])
    expect(r.labelled).toBe(1)
    expect(r.text).toBe('The casual level 2 rate is $31.20 an hour. [Source: Pay guides - Fair Work](https://www.fairwork.gov.au/pay-guides)')
  })

  it('SEPARATION — a figure that is in the business data is NEVER given a web citation, even if a page has it too', () => {
    // The owner's own average flat white is $5.80 (business tool result). A competitor page ALSO lists
    // $5.80. The line is about the owner's sales → it stays the owner's figure.
    const r = applyWebCitations('Your average flat white sells for $5.80.', [CAFE], [5.8])
    expect(r.labelled).toBe(0)
    expect(r.text.split('\n')[0]).toBe('Your average flat white sells for $5.80.')
  })

  it('SEPARATION — in a comparison only the web side is cited', () => {
    const answer = 'Your average flat white: $5.20 (your sales).\nBean There charges $6.10 for a latte.'
    const r = applyWebCitations(answer, [CAFE], [5.2])
    const [mine, theirs] = r.text.split('\n')
    expect(mine).toBe('Your average flat white: $5.20 (your sales).')
    expect(theirs).toContain('[Source: Bean There menu](https://beanthere.example.com/menu)')
  })

  it('CITATIONS PRESENT — web results used but nothing cited → a "Sources (web)" line', () => {
    const r = applyWebCitations('Nearby cafés charge a bit more than you.', [CAFE, FW], [])
    expect(r.footerAdded).toBe(true)
    expect(r.text).toMatch(/\n\nSources \(web\): \[Source: Bean There menu\]\(https:\/\/beanthere\.example\.com\/menu\) · \[Source: Pay guides - Fair Work\]/)
  })

  it('an answer that already cites its source is left exactly as written', () => {
    const a = 'Bean There charges $6.10 [Source: Bean There menu](https://beanthere.example.com/menu).'
    expect(applyWebCitations(a, [CAFE], [])).toEqual({ text: a, labelled: 0, footerAdded: false })
  })

  it('years and small counts are not treated as figures; tables and code are left alone', () => {
    const a = 'From 1 July 2026 the rules changed.\n| item | $6.10 |\n```\n$6.10\n```'
    const r = applyWebCitations(a, [CAFE, FW], [])
    expect(r.labelled).toBe(0)
  })

  it('no web results → the answer is untouched', () => {
    expect(applyWebCitations('Sales were $1,200.', [], []).text).toBe('Sales were $1,200.')
  })

  it('numbersIn reads money, commas and percentages', () => {
    expect(numbersIn('$1,250.50 and 12% and 7')).toEqual([1250.5, 12, 7])
  })
})

describe('webSourcesFromToolCalls — only what the model was actually shown', () => {
  it('reads web_search results and fetch_url pages; a limit-reached or failed call contributes nothing', () => {
    const s = webSourcesFromToolCalls([
      { name: 'web_search', result: { results: [{ title: 'A', url: 'https://a.example.com', snippet: '$4' }], summary: 'sum $9', citations: [] } },
      { name: 'web_search', result: { error: 'Search limit reached for today', limit_reached: true } },
      { name: 'fetch_url', result: { url: 'https://b.example.com', title: 'B', content: 'page $7' } },
      { name: 'fetch_url', result: { error: 'blocked' } },
      { name: 'query_sales', result: { rows: [{ total: 100 }] } },
    ])
    expect(s.map(x => x.url)).toEqual(['https://a.example.com', 'https://b.example.com'])
    expect(s[0].text).toContain('sum $9')
  })
})

describe('the source chip — a [Source: …](https://…) link renders as "web · site"', () => {
  it('recognises a citation and nothing else', () => {
    expect(webSourceLabel(['Source: Pay guides'], 'https://www.fairwork.gov.au/x')).toBe('Pay guides')
    expect(webSourceLabel('Fair Work', 'https://www.fairwork.gov.au/x')).toBeNull()
    expect(webSourceLabel('Source: x', '/pos/products')).toBeNull()
    expect(webSourceHost('https://www.fairwork.gov.au/x')).toBe('fairwork.gov.au')
  })
})

describe('web mode reaches the model and the lane choice', () => {
  it('the prompt facts say which figures are web and which are the owner\'s', () => {
    expect(webTurnFacts(true)).toMatch(/switched on "Search the web"/)
    expect(webTurnFacts(false)).toMatch(/business data tools/)
  })

  it('webMode skips the council (it has no web tools); without it the council is still offered', async () => {
    vi.stubEnv('ARIA_ONE_MIND', 'off') // MIND-1 — with one mind on, Quick has no council to skip
    const { understand, decide } = await import('@/lib/aria/ask/pipeline/run-turn')
    const base = {
      req: new Request('http://localhost/api/aria/ask', { method: 'POST' }),
      bid: 'ff5055a0-c351-4ada-817a-1804961035f3', userId: 'u1', supabase: {} as never,
      message: 'should I raise my coffee prices given what competitors charge?', conversationId: null, attachments: [], clientMessages: [],
      noticeRef: null, branchIntent: { mode: 'append' as const },
    }
    const u = await understand(base)
    expect(decide(u, base).map(s => s.name)).toContain('council')
    const lanes = decide(u, { ...base, webMode: true }).map(s => s.name)
    expect(lanes).not.toContain('council')
    expect(lanes[lanes.length - 1]).toBe('main')
    vi.unstubAllEnvs()
  })

  it('the route only turns web mode on for a literal true, and main.ts wires the switch and the citation pass', () => {
    const route = readFileSync(join(__dirname, '../../../app/api/aria/ask/route.ts'), 'utf8')
    expect(route).toMatch(/webMode = body\.web_search === true/)
    expect(route).toMatch(/webMode = formData\.get\('web_search'\) === 'true'/)
    const main = readFileSync(join(__dirname, '../ask/strategies/main.ts'), 'utf8')
    expect(main).toMatch(/const webTurn = input\.webMode === true \|\| wantsWebSearch\(message\)/)
    expect(main).toMatch(/applyWebCitations\(cleanResponse, webSources, businessNumbers\)/)
  })
})
