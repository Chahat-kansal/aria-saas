import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

let rows: unknown[] = []
vi.mock('@/lib/supabase-admin', () => {
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'gte', 'order']) q[m] = () => q
  q.limit = () => Promise.resolve({ data: rows, error: null })
  return { supabaseAdmin: { from: () => q } }
})
import { findCachedAnswer } from './cached-answer'

const Q = 'What were coffee sales yesterday?'
const chat = (answer: string) => ({
  last_message_at: new Date(Date.now() - 60_000).toISOString(),
  messages: [{ role: 'user', content: Q }, { role: 'assistant', content: answer }],
})

describe('the answer Aria falls back on in an outage', () => {
  beforeEach(() => { rows = [] })

  it('uses a real recent answer', async () => {
    rows = [chat('You sold 42 coffees yesterday for A$231.00.')]
    expect((await findCachedAnswer('b', Q))?.answer).toContain('42 coffees')
  })

  it('never quotes its own outage message, and still finds the real answer behind it', async () => {
    const apology = "Aria's thinking cap is off for a moment — your data is safe and everything else keeps working."
    rows = [chat(apology)]
    expect(await findCachedAnswer('b', Q)).toBeNull()
    rows = [chat(apology), chat('You sold 42 coffees yesterday for A$231.00.')]
    expect((await findCachedAnswer('b', Q))?.answer).toContain('42 coffees')
  })

  it('every outage message Aria writes today is one the filter knows', () => {
    for (const f of ['ask/strategies/main.ts', 'degraded-answer.ts']) {
      expect(readFileSync(join(__dirname, f), 'utf8')).toMatch(/thinking cap is off/)
    }
  })
})
