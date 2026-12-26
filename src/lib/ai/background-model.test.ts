import { describe, it, expect, vi, beforeEach } from 'vitest'

// FINISH-1 — the daily report and the nightly agents on Haiku 5.5, driven through the code that runs, on the body the SDK receives.
const h = vi.hoisted(() => ({ create: vi.fn() }))
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: (...a: unknown[]) => h.create(...a) as unknown } } }))
vi.mock('@/lib/supabase-lazy', () => ({ makeLazyServiceRoleClient: () => ({ from: () => ({ insert: async () => ({ error: null }) }) }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({ insert: async () => ({ error: null }) }) } }))
import { resolveBackgroundModelId, roomFor } from './model-rules'
import { runAriaModel } from '@/lib/aria/model-router'

const thinkingFirst = (text: string) => ({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } })
beforeEach(() => { h.create.mockReset(); process.env.ANTHROPIC_API_KEY = 'x'; delete process.env.ARIA_BACKGROUND_MODEL; delete process.env.OPENAI_API_KEY; delete process.env.OPENROUTER_API_KEY })

describe('background jobs on Haiku 5.5', () => {
  it('moves only the cheap tier, and one setting puts it back', () => {
    expect(resolveBackgroundModelId('claude-haiku-4-5-20251001', {})).toBe('claude-haiku-5-5')
    expect(resolveBackgroundModelId('claude-haiku-4-5-20251001', { ARIA_BACKGROUND_MODEL: 'haiku-4-5' })).toBe('claude-haiku-4-5-20251001')
    expect(resolveBackgroundModelId('claude-sonnet-4-6', {})).toBe('claude-sonnet-4-6')
    expect(roomFor('claude-haiku-5-5', 2500)).toBe(5250)
    expect(roomFor('claude-haiku-4-5-20251001', 2500)).toBe(2500)
  })
  it('the daily report: new model, room to think, no refused setting, and a reply that opens with thinking is read', async () => {
    h.create.mockResolvedValue(thinkingFirst('{"summary":"Quiet week"}'))
    const r = await runAriaModel({ task: 'daily_briefing', systemPrompt: 's', userPrompt: 'u', maxTokens: 2500 })
    expect(r).toMatchObject({ ok: true, provider: 'anthropic', data: { summary: 'Quiet week' } })
    const body = h.create.mock.calls[0][0] as Record<string, unknown>
    expect(body).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 5250 })
    expect(body).not.toHaveProperty('temperature')
  })
})
