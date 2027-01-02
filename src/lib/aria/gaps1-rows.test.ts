import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ biz: {} as Record<string, unknown>, tools: [] as unknown[], calls: [] as unknown[] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: h.biz, error: null }) }) }) }) } }))
vi.mock('@/lib/connectors/ask-tools', () => ({ businessHasConnectors: async () => h.tools.length > 0, availableConnectorTools: async () => h.tools, rankTools: (t: unknown[]) => t }))
vi.mock('@/lib/connectors/broker', () => ({ brokerCall: async (c: unknown) => { h.calls.push(c); return { status: 'ok', data: [{ subject: 'Milk price rise' }] } } }))
import { closeLines, episodeLines, type EpisodeFacts } from './episode/script'
import { repeatedRoutine } from './ask/repeated-routine'
import { workedLines } from './how-worked'
import { tapInstruction } from './tap-instruction'
import { venueLocation } from './search'
import { connectedAppFacts } from './research/store'

const facts: EpisodeFacts = { name: 'Chahat', dayName: 'Wednesday', yesterdayName: 'Tuesday', yesterday: { revenue: 1240.4, sales: 86 }, lastWeek: { revenue: 1100, sales: 80 }, low: { count: 1, names: ['Oat milk'] }, bookings: 2, waiting: { total: 3, first: 'Pay Riverina.' } }
describe('#42 the daily minute', () => {
  it('says the day in a few plain sentences, about a minute at most', () => {
    const t = episodeLines(facts).join(' ')
    expect(t).toContain('Tuesday took $1,240 from 86 sales. That’s $140 more than the Tuesday before.')
    expect(t).toContain('1 item is at or below'); expect(t).toContain('3 decisions are waiting on you. The first: Pay Riverina.')
    expect(t.split(' ').length).toBeLessThan(150)
  })
  it('an unread figure is never spoken as zero, and a first week has nothing to compare with', () => {
    expect(episodeLines({ ...facts, yesterday: null }).join(' ')).toMatch(/couldn’t read yesterday/)
    expect(episodeLines({ ...facts, lastWeek: { revenue: 0, sales: 0 } }).join(' ')).not.toMatch(/more than|less than/)
    expect(episodeLines({ ...facts, low: null, waiting: null }).join(' ')).not.toMatch(/Nothing/)
  })
})
describe('#43 a routine repeated', () => {
  const on = (days: string[], text = 'What should I order from Riverina?') => days.map(day => ({ text, day }))
  it('three Mondays → a Monday job; three mixed days → a small tool; two → nothing', () => {
    expect(repeatedRoutine(on(['2026-12-07', '2026-12-14', '2026-12-21']))).toBe('Every Monday at 7am, what should I order from Riverina')
    expect(repeatedRoutine(on(['2026-12-07', '2026-12-09', '2026-12-18']))).toMatch(/^Make me a little tool/)
    expect(repeatedRoutine(on(['2026-12-07', '2026-12-14']))).toBeNull()
    expect(repeatedRoutine(on(['2026-12-07', '2026-12-07', '2026-12-07']))).toBeNull() // one day, asked three times
    expect(repeatedRoutine(on(['2026-12-07', '2026-12-14', '2026-12-21'], 'yes ok'))).toBeNull()
  })
})
describe('B3 how it was worked out', () => {
  it('lists only what ran', () => {
    expect(workedLines({ secs: 6.2, council: false, figures: 0, tools: [{ name: 'query_sales', ms: 1200 }, { name: 'query_sales', ms: 900 }, { name: 'zzz', ms: 10 }] })).toEqual(['Read your sales (2 times), 2 s', 'Used one of my tools, under a second', 'Took 6 s in all'])
    expect(workedLines({ secs: 2, council: false, figures: 0, tools: [] })[0]).toMatch(/No further look-ups/)
  })
})
describe('C10 / C11 tap to change', () => {
  it('names the exact words, and only them', () => {
    expect(tapInstruction('Closes  at 3pm', 'replace', 'Closes at 2pm ')).toBe('Change only the text that reads "Closes at 3pm". It must now read exactly: "Closes at 2pm". Leave every other word, figure and the design as they are.')
  })
  it('the frame can never run scripts', () => {
    // FREE-DESIGN-1 — the frame moved to PageFrame, which the card and the pane share. Same rule.
    const src = readFileSync('src/components/aria/PageFrame.tsx', 'utf8') + readFileSync('src/components/aria/DocPane.tsx', 'utf8')
    expect(src).toMatch(/sandbox="allow-same-origin"/); expect(src).not.toMatch(/sandbox="[^"]*allow-scripts/)
    // Taps are read by our page: Safari never calls listeners put inside a script-less frame.
    expect(src).toMatch(/pointerEvents: 'none'/); expect(src).not.toMatch(/contentDocument[\s\S]{0,60}addEventListener/)
    expect(readFileSync('src/components/aria/ArtifactCard.tsx', 'utf8')).toMatch(/!interactive && !\['reel', 'tool_app'/)
  })
})
describe('N6 search near the venue', () => {
  it('uses the suburb and state; never the address; Australia when unknown', async () => {
    h.biz = { suburb: 'Brunswick', city: 'Melbourne', business_state: 'VIC', timezone: 'Australia/Melbourne', country: null, address: '1 Sydney Rd' }
    expect(await venueLocation('b')).toEqual({ type: 'approximate', country: 'AU', city: 'Brunswick', region: 'VIC', timezone: 'Australia/Melbourne' })
    h.biz = {}; expect(await venueLocation('b')).toEqual({ type: 'approximate', country: 'AU' })
  })
})
describe('F5 research over connected apps', () => {
  const tool = (name: string, o: object) => ({ name, service: 'Gmail', access: 'read', mode: 'always', input_schema: { type: 'object', properties: {}, required: [] }, ...o })
  it('runs only reads allowed without asking, with a plain search; skips a tool that needs an id', async () => {
    h.tools = [tool('gmail_search', { input_schema: { properties: {}, required: ['query'] } }), tool('gmail_read', { input_schema: { properties: {}, required: ['message_id'] } }), tool('gmail_send', { access: 'write' }), tool('drive_list', { mode: 'ask' })]
    expect(await connectedAppFacts('b', 'milk price rise')).toEqual([{ app: 'Gmail', text: '[{"subject":"Milk price rise"}]' }])
    expect(h.calls).toEqual([{ businessId: 'b', tool: 'gmail_search', input: { query: 'milk price rise' }, via: 'ask', userId: null }])
  })
  it('nothing connected → nothing read', async () => { h.tools = []; expect(await connectedAppFacts('b', 'x')).toEqual([]) })
})
describe('MS-WATCH (M95b) the minute at closing', () => {
  const day = { takings: 1240.5, refunds: 40.5, transactions: 86, certain: 'at_most' as const, made: 312.4, headline: 'At most $312.40', missing: [{ key: 'goods' as const, says: 'x', short: '2 items have no cost', fix: null, real_is: 'lower' as const }] }
  const say = (o: object) => closeLines({ dayName: 'Tuesday', day: { ...day, ...o }, waiting: { total: 0, first: null } }).join(' ')
  it('says the figures Made today shows, and what is missing from them', () => { expect(say({})).toBe('That’s Tuesday closed. You took $1,200.00 from 86 sales, after $40.50 in refunds. You made at most $312.40, after costs. Not complete: 2 items have no cost. Nothing is waiting on you. That’s your minute. Good night.') })
  it('a loss, a figure not known, no sales and an unread day are each said plainly', () => {
    expect(say({ made: -20, headline: 'Lost $20.00', certain: 'exact', missing: [] })).toContain('Lost $20.00, after costs.'); expect(say({ made: null, certain: 'not_known' })).toContain('What you made isn’t known yet, because 2 items have no cost.')
    expect(say({ takings: 0, refunds: 0, transactions: 0 })).toContain('Nothing went through the till.'); expect(closeLines({ dayName: 'the day', day: null, waiting: null }).join(' ')).toMatch(/won’t guess/)
  })
})
