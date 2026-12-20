import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import { rankNav } from './palette-rank'

// FIX-ROUND-4B Phase 5 — phone audit T7.
// MUTATION CHECKS (RUN-FIX-ROUND-4B.md):
//  - make contextRank always 0 → "owner in the dashboard gets /dashboard/customers first" red
//  - remove the /dashboard/customers entry from AriaCommandBar → "the palette lists" red

const R = [
  { label: 'Customer Winback', href: '/dashboard/winback', description: 'Re-engage lapsed customers' },
  { label: 'POS customers', href: '/pos/customers', description: 'Customer management' },
  { label: 'Customers', href: '/dashboard/customers', description: 'Customer insights' },
]

describe('rankNav', () => {
  it('owner in the dashboard gets /dashboard/customers first', () => {
    expect(rankNav(R, 'customers', '/dashboard/staff')[0].href).toBe('/dashboard/customers')
  })
  it('owner in the dashboard: dashboard routes before POS routes in the same band', () => {
    const pos = { label: 'Customers (till)', href: '/pos/customers', description: '' }
    const r = rankNav([pos, { label: 'Customers hub', href: '/dashboard/x', description: '' }], 'cust', '/dashboard')
    expect(r.map(x => x.href)).toEqual(['/dashboard/x', '/pos/customers'])
  })
  it('a cashier in the POS gets the POS route first in the same band', () => {
    const pos = { label: 'Customers (till)', href: '/pos/customers', description: '' }
    const r = rankNav([{ label: 'Customers hub', href: '/dashboard/x', description: '' }, pos], 'cust', '/pos/terminal')
    expect(r[0].href).toBe('/pos/customers')
  })
  it('keeps the old filter and the cap of 5', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ label: 'Page ' + i, href: '/dashboard/p' + i, description: '' }))
    expect(rankNav(many, 'page', '/dashboard')).toHaveLength(5)
    expect(rankNav(R, 'zzz', '/dashboard')).toEqual([])
  })
})

describe('the palette lists the owner Customers page', () => {
  it('has /dashboard/customers and ranks through rankNav', () => {
    const src = readFileSync(path.join(__dirname, '../../components/aria/AriaCommandBar.tsx'), 'utf8')
    expect(src).toContain("href: '/dashboard/customers'")
    expect(src).toContain('return rankNav(NAV_ROUTES, query, pathname, 5);')
  })
})
