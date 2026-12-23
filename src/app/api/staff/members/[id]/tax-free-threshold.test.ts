import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'

// FIX-MONEY-1 P9 — PATCH /api/staff/members/[id] dropped `tax_free_threshold`, so the payroll page's
// checkbox never saved and PAYG kept withholding on the old scale. It is now written, and the update
// error is surfaced (500), never a silent 200.
// MUTATION CHECK: remove 'tax_free_threshold' from the boolean field list → the first test goes red.

const h = vi.hoisted(() => ({ updates: [] as Record<string, unknown>[], failUpdate: false }))

// Who may pass the owner gate is tested in lib/staff/team3-lock.test.ts; here the signed-in user is the owner.
vi.mock('@/lib/staff/team-actor', async orig => (await import('@/lib/staff/test-owner')).ownerGates(orig))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => {
      const q: Record<string, unknown> = {}
      q.select = () => q
      q.eq = () => q
      q.update = (p: Record<string, unknown>) => { h.updates.push(p); return q }
      q.maybeSingle = async () => ({ data: { id: 's1', business_id: 'b1', bank_bsb: null, bank_account_number: null, bank_account_name: null }, error: null })
      q.single = async () => h.failUpdate
        ? { data: null, error: { message: 'update rejected' } }
        : { data: { id: 's1', ...h.updates[h.updates.length - 1] }, error: null }
      return q
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))

// The route's first import is slow (cold module graph); load it once before the clock starts.
beforeAll(async () => { await import('./route') }, 60_000)
beforeEach(() => { h.updates.length = 0; h.failUpdate = false })

async function patch(body: Record<string, unknown>): Promise<Response> {
  const { PATCH } = await import('./route')
  return PATCH(new Request('http://aria.test/api/staff/members/s1', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), { params: { id: 's1' } }) as Promise<Response>
}

describe('PATCH /api/staff/members/[id] — tax-free threshold', () => {
  it('writes tax_free_threshold (both values)', async () => {
    expect((await patch({ tax_free_threshold: false })).status).toBe(200)
    expect(h.updates[0].tax_free_threshold).toBe(false)
    await patch({ tax_free_threshold: true })
    expect(h.updates[1].tax_free_threshold).toBe(true)
  })
  it('leaves it alone when not sent', async () => {
    await patch({ position: 'Barista' })
    expect(h.updates[0]).not.toHaveProperty('tax_free_threshold')
  })
  it('a failed update is a 500, not a silent success', async () => {
    h.failUpdate = true
    const res = await patch({ tax_free_threshold: false })
    expect(res.status).toBe(500)
  })
})
