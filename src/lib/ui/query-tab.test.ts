import { describe, it, expect } from 'vitest'
import { tabFromQuery } from './query-tab'

const TABS = ['listings', 'enquiries'] as const

describe('tabFromQuery (FIX-MOBILE-2 — sidebar ?tab= links must open the named tab)', () => {
  it('opens the tab named in the URL', () => {
    expect(tabFromQuery('enquiries', TABS, 'listings')).toBe('enquiries')
  })
  it('is case- and space-tolerant', () => {
    expect(tabFromQuery(' Enquiries ', TABS, 'listings')).toBe('enquiries')
  })
  it('falls back for a missing or unknown tab', () => {
    expect(tabFromQuery(null, TABS, 'listings')).toBe('listings')
    expect(tabFromQuery('', TABS, 'listings')).toBe('listings')
    expect(tabFromQuery('drop table', TABS, 'listings')).toBe('listings')
  })
})
