import { describe, it, expect } from 'vitest'
import { dedupeNavSections } from './sidebar-nav-dedupe'

const ORDER = ['Overview', 'Customer surfaces', 'Growth', 'Marketing', 'Operations', 'Warehouse', 'Revenue', 'Reputation', 'Intelligence', 'Pro tools', 'VisaAI', 'Modules', 'Settings']
const i = (href: string, label = href) => ({ href, label })

// The sections Sidebar.tsx built for the live account on 19 Dec 2026 (cafe/retail config), trimmed
// to the entries that matter. Both duplicates seen on the phone are here.
function liveSections() {
  return {
    Overview: [i('/dashboard'), i('/dashboard/customers'), i('/dashboard/invoices', 'Invoices'), i('/dashboard/ask-aria')],
    Growth: [i('/dashboard/bundles'), i('/dashboard/finance'), i('/dashboard/parcel-tracking', 'Parcel tracking')],
    Operations: [i('/dashboard/delivery'), i('/dashboard/parcel-tracking', 'Parcel tracking'), i('/dashboard/inventory')],
    Revenue: [i('/dashboard/winback'), i('/dashboard/invoices', 'Invoices'), i('/dashboard/gift-cards')],
    Settings: [i('/dashboard/xero')],
  }
}

function hrefCounts(s: Record<string, { href: string }[]>, order: string[]) {
  const c = new Map<string, number>()
  for (const sec of order) for (const it of s[sec] ?? []) c.set(it.href, (c.get(it.href) ?? 0) + 1)
  return c
}

describe('dedupeNavSections', () => {
  it('shows Parcel tracking once (Operations) and Invoices once (Revenue)', () => {
    const out = dedupeNavSections(liveSections(), ORDER)
    for (const [href, n] of hrefCounts(out, ORDER)) expect(n, href).toBe(1)
    expect(out.Operations.map(x => x.href)).toContain('/dashboard/parcel-tracking')
    expect(out.Growth.map(x => x.href)).not.toContain('/dashboard/parcel-tracking')
    expect(out.Revenue.map(x => x.href)).toContain('/dashboard/invoices')
    expect(out.Overview.map(x => x.href)).not.toContain('/dashboard/invoices')
  })
  it('removes nothing that is not duplicated, and keeps section order of items', () => {
    const before = liveSections()
    const out = dedupeNavSections(before, ORDER)
    expect(out.Overview.map(x => x.href)).toEqual(['/dashboard', '/dashboard/customers', '/dashboard/ask-aria'])
    expect(out.Growth.map(x => x.href)).toEqual(['/dashboard/bundles', '/dashboard/finance'])
    expect(out.Settings).toEqual(before.Settings)
  })
  it('never removes the last visible copy (industry without invoices in Revenue)', () => {
    const s = liveSections(); s.Revenue = s.Revenue.filter(x => x.href !== '/dashboard/invoices')
    const out = dedupeNavSections(s, ORDER)
    expect(out.Overview.map(x => x.href)).toContain('/dashboard/invoices')
  })
  it('falls back to the first rendered section for duplicates with no home', () => {
    const out = dedupeNavSections({ Growth: [i('/x')], Intelligence: [i('/x')] }, ORDER, {})
    expect(out.Growth).toHaveLength(1)
    expect(out.Intelligence).toHaveLength(0)
  })
  it('ignores sections the sidebar does not render (cannot hide a rendered link in favour of one)', () => {
    const out = dedupeNavSections({ Inventory: [i('/x')], Operations: [i('/x')] }, ORDER, { '/x': 'Inventory' })
    expect(out.Operations).toHaveLength(1)
  })
})
