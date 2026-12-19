import { describe, it, expect } from 'vitest'
import { readAriaSse } from './ask-sse'

/**
 * ASK-LATENCY-1 item 3 — the `stage` frame may now carry a `label`. Additive: a frame without one
 * still reaches `onStage` exactly as before, and the label never leaks into the answer text.
 */
function sse(frames: unknown[]): Response {
  const body = frames.map(f => `data: ${JSON.stringify(f)}\n\n`).join('')
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
}

describe('ASK-LATENCY-1 item 3 — readAriaSse hands the stage label to the caller', () => {
  it('passes the label through, and an old label-less frame as undefined', async () => {
    const seen: Array<[string, string | undefined]> = []
    const out = await readAriaSse<{ response?: string }>(sse([
      { type: 'stage', stage: 'thinking' },
      { type: 'stage', stage: 'reading', label: 'Looking at your sales, stock and staff…' },
      { type: 'done', payload: { response: 'Answer.' } },
    ]), { onStage: (s, l) => seen.push([s, l]) })
    expect(seen).toEqual([['thinking', undefined], ['reading', 'Looking at your sales, stock and staff…']])
    expect(out.response).toBe('Answer.')
  })

  it('an old one-argument handler still works (the second argument is optional)', async () => {
    const stages: string[] = []
    const oldHandler = (s: string) => { stages.push(s) }
    await readAriaSse(sse([{ type: 'stage', stage: 'weighing', label: 'x' }, { type: 'done', payload: { response: 'a' } }]), { onStage: oldHandler })
    expect(stages).toEqual(['weighing'])
  })
})
