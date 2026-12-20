import { describe, it, expect } from 'vitest'
import { insightAction, normalisePath } from './insight-link'

describe('normalisePath', () => {
  it('drops query, hash and trailing slash', () => {
    expect(normalisePath('/dashboard/marketing/?x=1#y')).toBe('/dashboard/marketing')
    expect(normalisePath('/')).toBe('/')
  })
})

describe('insightAction (FIX-MOBILE-2 — "Take action →" must not link to the page you are on)', () => {
  it('keeps a link that goes to a different page unchanged', () => {
    expect(insightAction('/dashboard/parcel-tracking', '/dashboard/orders', 'x')).toEqual({ href: '/dashboard/parcel-tracking', label: 'Take action →', selfLink: false })
  })
  it('turns a self-link into an Ask Aria question about the insight', () => {
    const a = insightAction('/dashboard/marketing', '/dashboard/marketing/', 'Two automations are paused.')
    expect(a?.selfLink).toBe(true)
    expect(a?.href.startsWith('/dashboard/ask-aria?q=')).toBe(true)
    expect(decodeURIComponent(a!.href.split('q=')[1])).toContain('Two automations are paused.')
    expect(a?.href).not.toBe('/dashboard/marketing')
  })
  it('keeps a same-path link that targets a tab or anchor', () => {
    expect(insightAction('/dashboard/marketplace?tab=enquiries', '/dashboard/marketplace', 'x')?.href).toBe('/dashboard/marketplace?tab=enquiries')
  })
  it('shows nothing for a self-link with no insight text', () => {
    expect(insightAction('/dashboard/orders', '/dashboard/orders', '')).toBeNull()
  })
  it('shows nothing without a link', () => {
    expect(insightAction(undefined, '/dashboard', 'x')).toBeNull()
  })
})

// FIX-ROUND-4A P2 (phone audit T2) — the Customers card's link carried the raw insight:
// `**Add your first product to the POS now…**` with literal asterisks and %0A%0A line breaks.
describe('insightAction — the Ask link is one plain line, never markdown', () => {
  const raw = 'You have no customers yet.\n\n**Add your first product to the POS now so transactions can start building that picture.**'
  it('strips ** and line breaks from the question it types into Ask', () => {
    const a = insightAction('/dashboard/customers', '/dashboard/customers', raw)!
    const q = decodeURIComponent(a.href.split('q=')[1])
    expect(q).not.toContain('**')
    expect(q).not.toContain('\n')
    expect(a.href).not.toContain('%0A')
    expect(q).toContain('Add your first product to the POS now')
  })
})
