import { describe, it, expect, vi, beforeEach } from 'vitest'
const db = vi.hoisted(() => ({ answered: [] as unknown[], readError: null as null | { message: string }, incidents: 0 }))
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: false, remaining: 0, retryAfter: 0 }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  const q: Record<string, unknown> = {}
  for (const k of ['select', 'eq', 'is', 'gte', 'order']) q[k] = () => q
  q.limit = async () => t === 'aria_ai_calls' ? { data: db.answered, error: db.readError } : { data: [], error: null }
  q.insert = () => { db.incidents++; return { select: () => ({ single: async () => ({ data: { id: 'i1' }, error: null }) }) } }
  return q
} } }))
const { recordAnthropicFailure } = await import('./circuit-breaker')
beforeEach(() => { db.answered = []; db.readError = null; db.incidents = 0 })

describe('MIND-1 slow is not down', () => {
  it('a slow adviser does not move everyone to the backup while Claude is answering', async () => {
    db.answered = [{ id: 'x' }]
    expect((await recordAnthropicFailure('Anthropic call timed out after 18000ms')).tripped).toBe(false)
    expect(db.incidents).toBe(0)
  })
  it('timeouts with no answer from Claude still trip it, and so does an unreadable log', async () => {
    expect((await recordAnthropicFailure('Anthropic call timed out after 18000ms')).tripped).toBe(true)
    db.readError = { message: 'x' }
    expect((await recordAnthropicFailure('Anthropic call timed out after 18000ms')).tripped).toBe(true)
  })
  it('an overload trips it whatever else succeeded', async () => {
    db.answered = [{ id: 'x' }]
    expect((await recordAnthropicFailure('529 overloaded_error')).tripped).toBe(true)
  })
})
