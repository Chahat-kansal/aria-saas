import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// FIX-NARRATIVE-AUTHZ — rail: a caller-supplied business_id is checked against businesses.user_id
// BEFORE the in-memory cache is read (a cache hit never runs RLS, so the order is the fix).
describe('activity-narrative ownership check', () => {
  const src = readFileSync('src/app/api/aria/activity-narrative/route.ts', 'utf8')
  it('verifies a requested business_id belongs to the user', () => {
    expect(src).toMatch(/if \(requestedBid\) \{[\s\S]*?\.eq\('id', requestedBid\)\.eq\('user_id', user\.id\)/)
  })
  it('checks ownership before reading the cache', () => {
    const check = src.indexOf("eq('user_id', user.id)")
    const cache = src.indexOf('_narrativeCache.get(businessId)')
    expect(check).toBeGreaterThan(-1)
    expect(cache).toBeGreaterThan(check)
  })
})
