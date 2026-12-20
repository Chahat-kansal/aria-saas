import { describe, it, expect, vi } from 'vitest'
import { idFromHash, scrollToHashWhenReady } from './hash-scroll'

describe('idFromHash', () => {
  it('strips the # and decodes', () => {
    expect(idFromHash('#bank')).toBe('bank')
    expect(idFromHash('#slow%2Dday')).toBe('slow-day')
  })
  it('returns null for no hash', () => {
    expect(idFromHash('')).toBeNull()
    expect(idFromHash('#')).toBeNull()
    expect(idFromHash(null)).toBeNull()
  })
})

describe('scrollToHashWhenReady (FIX-MOBILE-2 — #bank / #slow-day must land on their section)', () => {
  it('waits for a late-rendered element, then scrolls to it', async () => {
    const scrollIntoView = vi.fn()
    let calls = 0
    const ok = await scrollToHashWhenReady('#bank', {
      find: id => { calls += 1; return id === 'bank' && calls >= 3 ? { scrollIntoView } : null },
      schedule: fn => { fn(); return 0 },
    })
    expect(ok).toBe(true)
    expect(calls).toBe(3)
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
  })
  it('gives up after maxTries when the anchor never appears', async () => {
    const ok = await scrollToHashWhenReady('#missing', { find: () => null, schedule: fn => { fn(); return 0 } }, 5)
    expect(ok).toBe(false)
  })
  it('does nothing without a hash', async () => {
    const find = vi.fn()
    expect(await scrollToHashWhenReady('', { find, schedule: fn => { fn(); return 0 } })).toBe(false)
    expect(find).not.toHaveBeenCalled()
  })
})
