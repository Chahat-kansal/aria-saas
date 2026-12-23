import { describe, it, expect, vi, beforeEach } from 'vitest'

const create = vi.hoisted(() => vi.fn())
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create, stream: vi.fn() } } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({ insert: async () => ({ error: null }) }), rpc: async () => ({ data: null, error: null }) } }))
vi.mock('@/lib/aria/circuit-breaker', async o => ({ ...(await o() as object), isAnthropicCircuitOpen: async () => ({ open: false }), recordAnthropicSuccess: async () => {}, recordAnthropicFailure: async () => ({ tripped: false }) }))

import { judgementSentences, lastSaleFact, mindFacts, mindSystemPrompt, oneMindOn } from './mind'
import { resolveMindModelId } from '@/lib/ai/model-rules'
import { callAnthropicWithTools } from './providers/anthropic'

describe('MIND-1 the page the strong model works from', () => {
  it('is the same for every business, carries the constitution, and none of the old fixed shapes', () => {
    const p = mindSystemPrompt()
    expect(p).toBe(mindSystemPrompt())
    expect(p).toContain('You are Aria')
    expect(p).toMatch(/write for this question/)
    expect(p).not.toMatch(/Minimum 3-4 paragraphs|NEVER give a one-line|supabaseAdmin|MUST search/)
  })
  it('lifts the live facts and this turn’s own additions, and leaves the old rules behind', () => {
    const long = 'OLD RULES ' + 'CURRENT BUSINESS: Sip (cafe)\nRevenue today: $12.00\nDATA INTEGRITY RULES:\n- Minimum 3-4 paragraphs'
    const f = mindFacts(long + '\nHOUSE RULE: no discounts', long.length, 'Last completed sale on the till: 25 August 2026', [{ kind: 'fact', content: 'closed Mondays' }])!
    expect(f).toContain('Revenue today: $12.00')
    expect(f).toContain('HOUSE RULE: no discounts')
    expect(f).toContain('closed Mondays')
    expect(f).not.toMatch(/Minimum 3-4|OLD RULES/)
    expect(mindFacts('no markers here', 5, '')).toBeNull()
  })
  it('states the last sale with no cause attached', () => {
    const s = lastSaleFact('2026-08-25T02:00:00Z', 'Australia/Melbourne', new Date('2026-12-24T00:00:00Z'))
    expect(s).toContain('25 August 2026')
    expect(s).toContain('do not say why')
    expect(s).not.toMatch(/sync|broken|offline/i)
    expect(lastSaleFact(null, 'Australia/Melbourne')).toContain('none has ever')
  })
  it('a suggested price is judgement; a claim about the records is not', () => {
    expect(judgementSentences("I'd price it at $8.50. You sold 40 last week.")).toEqual(["I'd price it at $8.50."])
    expect(judgementSentences('I would act now: you made $9,000 last week.')).toEqual([])
  })
  it('switches', () => {
    expect(oneMindOn({})).toBe(true)
    expect(oneMindOn({ ARIA_ONE_MIND: 'off' })).toBe(false)
    expect(resolveMindModelId({})).toBe('claude-haiku-5-5')
    expect(resolveMindModelId({ ARIA_MIND_MODEL: 'claude-opus-5-5' })).toBe('claude-opus-5-5')
    expect(resolveMindModelId({ ARIA_MIND_MODEL: 'typo' })).toBe('claude-haiku-5-5')
    expect(resolveMindModelId({ ARIA_MIND_MODEL: 'claude-sonnet-5-5' })).toBe('claude-sonnet-5-5')
  })
})

describe('MIND-1 the look-up loop', () => {
  const usage = { input_tokens: 1, output_tokens: 1 }
  const tool = (id: string) => ({ type: 'tool_use', id, name: 'query_sales', input: {} })
  const bodies: Array<Record<string, any>> = []
  beforeEach(() => {
    bodies.length = 0; create.mockReset()
    create.mockImplementation(async (b: Record<string, any>) => {
      bodies.push(JSON.parse(JSON.stringify(b)))
      return b.tool_choice?.type === 'none'
        ? { content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'the answer' }], stop_reason: 'end_turn', usage }
        : { content: [tool('a' + bodies.length), tool('b' + bodies.length)], stop_reason: 'tool_use', usage }
    })
  })
  const go = (deep: boolean, executeTool: () => Promise<unknown>) => callAnthropicWithTools({
    model: 'mind', systemPrompt: 's', userPrompt: 'q', tools: [{ name: 'query_sales', input_schema: { type: 'object' } }] as never,
    executeTool, maxIterations: 4, deep, agentKey: 'ask_aria', role: 'chat',
  })
  it('always ends with a written answer, even when the model keeps asking for tools', async () => {
    expect((await go(true, async () => 1)).raw).toBe('the answer')
    expect(bodies).toHaveLength(4)
    expect((await go(false, async () => 1)).raw).toBe('') // what happened before
  })
  it('runs look-ups asked for together at the same time', async () => {
    let now = 0, most = 0
    await go(true, async () => { now++; most = Math.max(most, now); await new Promise(r => setTimeout(r, 5)); now--; return 1 })
    expect(most).toBe(2)
  })
  it('a request the strong model refuses is answered by the older one; an outage is not repeated', async () => {
    create.mockImplementation(async (b: Record<string, any>) => {
      bodies.push(b)
      if (b.model === 'claude-haiku-5-5') throw new Error('400 invalid_request_error: nope')
      return { content: [{ type: 'text', text: 'older model' }], stop_reason: 'end_turn', usage }
    })
    expect((await go(true, async () => 1)).raw).toBe('older model')
    create.mockImplementation(async () => { throw new Error('Connection error.') })
    expect((await go(true, async () => 1)).success).toBe(false)
  })
  it('never sends more than the four cache marks the API allows', async () => {
    await go(true, async () => 1)
    for (const b of bodies) expect(JSON.stringify(b).split('"cache_control"').length - 1).toBeLessThanOrEqual(4)
    expect(JSON.stringify(bodies[3].messages)).toContain('cache_control')
  })
})
