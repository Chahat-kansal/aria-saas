import { describe, it, expect } from 'vitest'
import { pageRecordMention, withPageRecord } from './page-context'

const ID = '0b8c1f3e-1d2a-4c5b-9e7f-112233445566'
describe('OTHER-AI-45 P3 — Ask Aria Anywhere knows the record', () => {
  it('a staff member\'s own page becomes a staff mention (id only, lower-cased)', () => {
    expect(pageRecordMention('/dashboard/staff/' + ID.toUpperCase())).toEqual({ type: 'staff', id: ID, label: 'this staff member' })
    expect(pageRecordMention('/dashboard/staff/' + ID + '?tab=pay')).toMatchObject({ id: ID })
  })
  it.each(['/dashboard/staff', '/dashboard/staff/payroll/' + ID, '/dashboard/customers/' + ID, '/dashboard/staff/not-a-uuid', 42, null, '/x'.repeat(150)])('no record for %s', r => {
    expect(pageRecordMention(r)).toBeNull()
  })
  it('joins the explicit mentions without duplicating, max 8', () => {
    const ctx = { route: '/dashboard/staff/' + ID, page_name: 'Staff Management' }
    expect(withPageRecord([], ctx)).toEqual([{ type: 'staff', id: ID }])
    expect(withPageRecord([{ type: 'staff', id: ID }], ctx)).toHaveLength(1)
    expect(withPageRecord([], { page_name: 'Inventory' })).toEqual([])
  })
})
