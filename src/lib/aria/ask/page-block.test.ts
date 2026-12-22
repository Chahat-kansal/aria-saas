import { describe, expect, it, vi } from 'vitest'
const ID = '0b8c1f3e-1d2a-4c5b-9e7f-112233445566'
const seen: Array<{ table: string; eq: Record<string, string> }> = []
let rows: Record<string, unknown> = {}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (table: string) => {
  const q = { table, eq: {} as Record<string, string> }; seen.push(q)
  const c = { select: () => c, eq: (k: string, v: string) => { q.eq[k] = v; return c }, maybeSingle: async () => ({ data: rows[table] ?? null, error: null }) }
  return c
} } }))
import { pageBlock, pageFact } from './page-block'
import { pageRecord, withPageRecord } from './page-context'

describe('GAPS-1 — ask about this, on any page', () => {
  it('every record page maps to its own table; a CRM customer never becomes a till customer', () => {
    expect(withPageRecord([], { route: '/pos/products/' + ID })).toEqual([{ type: 'product', id: ID }])
    expect(withPageRecord([], { route: '/pos/customers/' + ID })).toEqual([{ type: 'customer', id: ID }])
    expect(pageRecord({ route: '/dashboard/customers/' + ID })).toMatchObject({ type: 'crm_customer', mention: false })
    expect(withPageRecord([], { route: '/dashboard/customers/' + ID })).toEqual([])
  })
  it('a record open in a panel wins; an odd type or id is ignored', () => {
    expect(pageRecord({ route: '/dashboard/invoices', record: { type: 'invoice', id: ID } })).toMatchObject({ type: 'invoice' })
    expect(withPageRecord([], { route: '/pos/suppliers', record: { type: 'supplier', id: ID } })).toEqual([{ type: 'supplier', id: ID }])
    expect(pageRecord({ route: '/dashboard/invoices', record: { type: 'businesses', id: ID } })).toBeNull()
    expect(pageRecord({ route: '/dashboard/invoices', record: { type: 'invoice', id: "1' or 1=1" } })).toBeNull()
  })
  it('names the page from the product map, never from the client', () => {
    expect(pageFact('/pos/products')).toContain('"Products"')
    expect(pageFact('/pos/products/' + ID)).toContain('"Products"')
    expect(pageFact('/not-a-page')).toBe(''); expect(pageFact(undefined)).toBe('')
  })
  it('reads the open invoice by id AND business, and says so when it is not this business\'s', async () => {
    rows = { invoices: { invoice_number: 'INV-7', bill_to_name: 'Milk Bar', total: 120, status: 'sent', issue_date: '2026-12-01', due_date: null } }
    const out = await pageBlock('biz', { route: '/dashboard/invoices', record: { type: 'invoice', id: ID } })
    expect(out).toContain('$120.00'); expect(out).toContain('due not set')
    expect(seen.at(-1)).toEqual({ table: 'invoices', eq: { id: ID, business_id: 'biz' } })
    rows = {}
    expect(await pageBlock('biz', { route: '/dashboard/invoices', record: { type: 'invoice', id: ID } })).toContain('could not be found')
  })
})
