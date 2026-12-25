import { describe, it, expect, vi } from 'vitest'

// The daily brain asked for a full JSON report but allowed only 800 output tokens, so the reply was
// cut mid-JSON and nothing reached the owner. This runs the real brain AND the real model router
// against a fake provider that cuts its reply at max_tokens, the way a real one does.
const calls: { max_tokens: number }[] = []
const REPLY_TOKENS = 1500
let REPLY = JSON.stringify({
  summary: 'Tuesday was quiet.', business_health_score: 60, observations: [],
  recommendations: [{ title: 'Trim milk order', recommendation: 'Order less', reason: 'x'.repeat(5000), priority: 'high' }],
  questions_to_ask_owner: [], missing_data: [],
})

vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create: async (p: { max_tokens: number }) => {
      calls.push(p)
      const text = p.max_tokens >= REPLY_TOKENS ? REPLY : REPLY.slice(0, Math.floor(REPLY.length * p.max_tokens / REPLY_TOKENS))
      return { content: [{ type: 'text', text }], usage: { input_tokens: 1, output_tokens: Math.min(p.max_tokens, REPLY_TOKENS) } }
    } }
  },
}))
vi.mock('@/lib/aria/ai-telemetry', () => ({ trackAICall: async (_m: unknown, fn: () => unknown) => fn() }))
vi.mock('@/lib/aria/get-business-context', () => ({ getBusinessContext: async () => null }))
vi.mock('@/lib/aria/get-system-prompt', () => ({ getSystemPrompt: async () => '' }))
vi.mock('@/lib/supabase-lazy', () => ({ makeLazyServiceRoleClient: () => ({}) }))

import { generateDailyDecisions } from '@/lib/aria/business-brain'

const DATA = {
      business: null,
      data_status: { has_sales_data: true, has_product_data: true, has_inventory_data: true, missing_required_data: [] },
      sales: [], sale_items: [], products: [], inventory: [], suppliers: [], supplier_costs: [], customers: [], staff: [], imports: [], previous_actions: [], raw_counts: {},
    }

describe('daily brain has room to finish its answer', () => {
  it('a full-length report parses on the first call, with no repair call', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test')
    vi.stubEnv('OPENAI_API_KEY', '')
    vi.stubEnv('OPENROUTER_API_KEY', '')
    const out = await generateDailyDecisions(DATA as never, true)
    expect(out.error).toBeUndefined()
    expect(out.recommendations).toHaveLength(1)
    expect(calls).toHaveLength(1)
    vi.unstubAllEnvs()
  })

  it('a reply cut off anyway shows its finished recommendations, and pays for no repair call', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test'); vi.stubEnv('OPENAI_API_KEY', ''); vi.stubEnv('OPENROUTER_API_KEY', '')
    calls.length = 0
    const whole = { title: 'Order milk', recommendation: 'Order 12', reason: 'Two left' }
    REPLY = '{"summary":"Busy.","recommendations":[' + JSON.stringify(whole) + ',{"title":"Half wri'
    const out = await generateDailyDecisions(DATA as never, true)
    expect(out.error).toBeUndefined()
    expect(out.recommendations.map(r => r.title)).toEqual(['Order milk'])
    expect(calls).toHaveLength(1)
    vi.unstubAllEnvs()
  })
})
