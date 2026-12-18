import { describe, it, expect } from 'vitest'
import { resolveRedisEnv } from './redis-env'

describe('resolveRedisEnv', () => {
  it('prefers the Vercel-provisioned KV_* database over the old UPSTASH_* one', () => {
    expect(resolveRedisEnv({ KV_REST_API_URL: 'https://new', KV_REST_API_TOKEN: 't2', UPSTASH_REDIS_REST_URL: 'https://dead', UPSTASH_REDIS_REST_TOKEN: 't1' }))
      .toEqual({ url: 'https://new', token: 't2' })
  })
  it('falls back to UPSTASH_* when KV_* is absent', () => {
    expect(resolveRedisEnv({ UPSTASH_REDIS_REST_URL: 'https://u', UPSTASH_REDIS_REST_TOKEN: 't' })).toEqual({ url: 'https://u', token: 't' })
  })
  it('returns null when neither pair is complete (production then fails closed, unchanged)', () => {
    expect(resolveRedisEnv({ KV_REST_API_URL: 'https://x' })).toBeNull()
  })
})
