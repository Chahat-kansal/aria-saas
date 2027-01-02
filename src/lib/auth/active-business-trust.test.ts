import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 — user_active_business is written from the browser and its RLS only checks
// user_id, so a signed-in user can point it at ANY business. getBid and verifyBusinessAccess must
// never treat that row as proof of access.
// MUTATION: return the active row without userCanUseBusiness, or restore verifyBusinessAccess's
// user_active_business membership check -> red.

const rows: Record<string, Array<Record<string, unknown>>> = {}
function table(name: string) {
  const filters: Array<[string, unknown]> = []
  const q: Record<string, unknown> = {}
  Object.assign(q, {
    select: () => q,
    eq: (c: string, v: unknown) => { filters.push([c, v]); return q },
    in: (c: string, v: unknown[]) => { filters.push(['__in', [c, v]]); return q },
    or: (expr: string) => {
      const ids = [...expr.matchAll(/\.eq\.([^,]+)/g)].map(m => m[1])
      filters.push(['__or_user', ids]); return q
    },
    order: () => q, limit: () => q,
    maybeSingle: async () => {
      const hit = (rows[name] ?? []).find(r => filters.every(([c, v]) =>
        c === '__in' ? (v as [string, unknown[]])[1].includes(r[(v as [string, unknown[]])[0]]) : c === '__or_user' ? (v as string[]).some(id => r.user_id === id || r.auth_user_id === id) : r[c] === v))
      return { data: hit ?? null, error: null }
    },
  })
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (n: string) => table(n) } }))

const fakeSession = { from: (n: string) => table(n) } as never

beforeEach(() => {
  rows.user_active_business = [{ user_id: 'attacker', business_id: 'victim-biz' }]
  rows.businesses = [
    { id: 'victim-biz', user_id: 'victim', is_active: true },
    { id: 'attacker-biz', user_id: 'attacker', is_active: true },
  ]
  rows.pos_users = []
})

describe('the active-business row is never proof of access', () => {
  it('getBid ignores an active row pointing at a business the user does not own', async () => {
    const { getBid } = await import('./get-bid')
    expect(await getBid(fakeSession, 'attacker')).toBe('attacker-biz')
  })

  it('getBid keeps an active row the user owns', async () => {
    rows.user_active_business = [{ user_id: 'victim', business_id: 'victim-biz' }]
    const { getBid } = await import('./get-bid')
    expect(await getBid(fakeSession, 'victim')).toBe('victim-biz')
  })

  it('getBid keeps an active row for a business the user is a POS user of', async () => {
    rows.pos_users = [{ id: 'p1', business_id: 'victim-biz', auth_user_id: 'attacker', role: 'manager', is_active: true }]
    const { getBid } = await import('./get-bid')
    expect(await getBid(fakeSession, 'attacker')).toBe('victim-biz')
  })

  it('verifyBusinessAccess refuses a business reached only through the active row', async () => {
    const { verifyBusinessAccess } = await import('./verify-business-access')
    const res = await verifyBusinessAccess('attacker', 'victim-biz')
    expect(res?.status).toBe(403)
  })

  it('verifyBusinessAccess lets the owner in even with no active row', async () => {
    rows.user_active_business = []
    const { verifyBusinessAccess } = await import('./verify-business-access')
    expect(await verifyBusinessAccess('victim', 'victim-biz')).toBeNull()
  })
})
