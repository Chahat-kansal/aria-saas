import { describe, it, expect, vi } from 'vitest'

/**
 * ASK-LATENCY-1 item 3 — the streaming route writes a lane's progress as a `stage` frame.
 *
 * The real route module, with the turn replaced by a lane that reports two steps and answers. The
 * consumer contract is checked on the wire: the type stays `stage`, the label is an extra field, and
 * the `done` payload is untouched.
 */
vi.mock('@/lib/api/with-error-capture', () => ({
  withBusinessContext: (_name: string, fn: unknown) => fn,
  withErrorCapture: (_name: string, fn: unknown) => fn,
}))
vi.mock('@/lib/aria/ask/pipeline/run-turn', () => ({
  runTurn: async (env: { onStage?: (s: string, l?: string) => void }) => {
    env.onStage?.('reading', 'Looking at your sales, stock and staff…')
    env.onStage?.('plain')
    return new Response(JSON.stringify({ response: 'done.' }), { headers: { 'Content-Type': 'application/json' } })
  },
}))
vi.mock('@/lib/aria/ask/strategies', () => ({ STRATEGIES: {} }))
vi.mock('@/lib/aria/ask/pipeline/admission', () => ({ admitBeforeParse: vi.fn(), admitBadRequest: vi.fn(), admitSpend: vi.fn() }))
vi.mock('@/lib/aria/ask/strategies/save-plan', () => ({ savePlanGate: vi.fn() }))
vi.mock('@/lib/aria/ask/pipeline/turn-record', () => ({ recordTurn: vi.fn() }))

describe('ASK-LATENCY-1 item 3 — stage frames on the wire', () => {
  it('writes thinking, then each lane step (label only when given), then done', async () => {
    const { POST } = await import('./route')
    const call = POST as unknown as (r: Request, c: unknown, b: unknown) => Promise<Response>
    const res = await call(new Request('http://aria.test/api/aria/ask', {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({ message: 'how is my business doing?' }),
    }), {}, { supabase: {}, userId: 'u1', businessId: 'b1' })
    const frames = (await res.text()).split('\n\n').filter(Boolean).map(f => JSON.parse(f.replace(/^data: /, '')))
    expect(frames).toEqual([
      { type: 'stage', stage: 'thinking' },
      { type: 'stage', stage: 'reading', label: 'Looking at your sales, stock and staff…' },
      { type: 'stage', stage: 'plain' },
      { type: 'done', payload: { response: 'done.' } },
    ])
  })
})
