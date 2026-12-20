import { describe, it, expect } from 'vitest'
import { publicMenuUrl } from './public-menu-url'

// FIX-ROUND-3B Phase 4 — MUTATION CHECK: swap the order in publicMenuUrl to prefer businessId over
// slug → "prefers the business slug" goes red.
describe('publicMenuUrl', () => {
  it('prefers the business slug (the canonical public menu URL)', () => {
    expect(publicMenuUrl('https://www.ariaos.site', 'sip-ff5055', 'ff5055a0-c351-4ada-817a-1804961035f3'))
      .toBe('https://www.ariaos.site/menu/sip-ff5055')
  })
  it('falls back to the business id, which /menu/[slug] also resolves', () => {
    expect(publicMenuUrl('https://x.test/', null, 'abc')).toBe('https://x.test/menu/abc')
    expect(publicMenuUrl('https://x.test', '  ', 'abc')).toBe('https://x.test/menu/abc')
  })
  it('returns null rather than a dead link when neither is known', () => {
    expect(publicMenuUrl('https://x.test', null, '')).toBeNull()
    expect(publicMenuUrl('https://x.test', undefined, undefined)).toBeNull()
  })
})
