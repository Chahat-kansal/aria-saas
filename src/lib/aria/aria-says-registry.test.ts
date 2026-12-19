import { describe, it, expect, beforeEach } from 'vitest'
import { claimPageInsight, isPageInsightClaimed, isSelfLink, normalisePath, __resetPageInsightClaims } from './aria-says-registry'

describe('aria-says registry — FIX-HONESTY-1: one insight per page view', () => {
  beforeEach(() => __resetPageInsightClaims())

  it('a mounted card claims its page; the strip sees the claim', () => {
    expect(isPageInsightClaimed('/dashboard/reviews')).toBe(false)
    const release = claimPageInsight('/dashboard/reviews')
    expect(isPageInsightClaimed('/dashboard/reviews/')).toBe(true)
    expect(isPageInsightClaimed('/dashboard/reviews?tab=x')).toBe(true)
    expect(isPageInsightClaimed('/dashboard/orders')).toBe(false)
    release()
    expect(isPageInsightClaimed('/dashboard/reviews')).toBe(false)
  })

  it('two cards on one page: the claim holds until both unmount', () => {
    const a = claimPageInsight('/dashboard/x'); const b = claimPageInsight('/dashboard/x')
    a(); expect(isPageInsightClaimed('/dashboard/x')).toBe(true)
    b(); expect(isPageInsightClaimed('/dashboard/x')).toBe(false)
  })

  it('a "Take action" link to the page you are on is a self-link', () => {
    expect(isSelfLink('/dashboard/marketing', '/dashboard/marketing')).toBe(true)
    expect(isSelfLink('/dashboard/marketing?x=1', '/dashboard/marketing/')).toBe(true)
    expect(isSelfLink('/dashboard/campaigns', '/dashboard/marketing')).toBe(false)
    expect(isSelfLink(null, '/dashboard/marketing')).toBe(false)
    expect(isSelfLink('https://example.com/dashboard/marketing', '/dashboard/marketing')).toBe(false)
  })

  it('normalisePath keeps root', () => {
    expect(normalisePath('/')).toBe('/')
    expect(normalisePath('/dashboard/')).toBe('/dashboard')
  })
})

import { ariaSaysView } from './aria-says-registry'

describe('ariaSaysView — the card always reaches a final state', () => {
  it('null insight without no_data is FINAL ("nothing"), never an endless "thinking"', () => {
    expect(ariaSaysView({ loading: false, error: false, result: { insight: null, no_data: false } })).toBe('nothing')
  })
  it('other states', () => {
    expect(ariaSaysView({ loading: true, error: false, result: null })).toBe('loading')
    expect(ariaSaysView({ loading: false, error: true, result: null })).toBe('error')
    expect(ariaSaysView({ loading: false, error: false, result: { insight: 'x' } })).toBe('insight')
    expect(ariaSaysView({ loading: false, error: false, result: { insight: null, no_data: true } })).toBe('no_data')
  })
})
