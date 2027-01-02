/** M82 — the store does not answer: each limiter does what it says, and nothing throws. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ down: true }))
vi.mock('@upstash/redis', () => ({ Redis: class {} }))
vi.mock('@upstash/ratelimit', () => ({ Ratelimit: class { static slidingWindow = () => ({}); async limit() { if (h.down) throw new Error('unreachable'); return { success: true, remaining: 4, reset: Date.now() + 1000 } } } }))
vi.mock('./redis-env', () => ({ resolveRedisEnv: () => ({ url: 'https://x.test', token: 't' }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { rpc: async () => ({ data: null, error: { message: 'down' } }) } }))
import { checkRateLimit, limit, TIER_WHEN_DOWN } from './rate-limit'
import { rateLimit } from './security/rate-limit'
let said: string[]
beforeEach(() => { h.down = true; said = []; vi.spyOn(console, 'error').mockImplementation((...a) => { said.push(a.join(' ')) }) })
afterEach(() => vi.restoreAllMocks())
describe('the limiter store is down', () => {
  it('refuse and allow are what the caller wrote, and the log holds no phone number', async () => {
    expect(await limit('cx-send:phone:+61400111222', { requests: 3, window: '15 m', whenDown: 'refuse' })).toMatchObject({ ok: false, retryAfter: 60 })
    expect(await limit('live-viewers:x', { requests: 3, window: '1 m', whenDown: 'allow' })).toMatchObject({ ok: true, retryAfter: 0 })
    expect(said.join()).not.toContain('400111222')
  })
  it('each tier', async () => { for (const [t, w] of Object.entries(TIER_WHEN_DOWN)) expect([t, (await checkRateLimit(t as never, 'u')).ok]).toEqual([t, w === 'allow']) })
  it('the other store', async () => { expect((await rateLimit('k', 1, 60, { failClosed: true })).allowed).toBe(false); expect((await rateLimit('k', 1, 60, { failClosed: false })).allowed).toBe(true) })
  it('and when it is up, its answer stands', async () => { h.down = false; expect(await limit('a', { requests: 1, window: '1 m', whenDown: 'refuse' })).toMatchObject({ ok: true, remaining: 4 }) })
})
