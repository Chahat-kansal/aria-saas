import { beforeEach, describe, expect, it, vi } from 'vitest'

// PHONE-PASS P4 — an owner who typed 9 am got a timesheet at 8 pm: the form sends no zone and it was stored as UTC.
const saved: Record<string, unknown>[] = []
// TEAM-7 — the route now also asks whether the day is in a closed pay period and writes the change table. Neither is what this file is about: no period, and any write is accepted.
const noRows = () => { const q: Record<string, unknown> = {}; for (const k of ['select', 'eq', 'lte', 'gte', 'order']) q[k] = () => q; q.insert = async () => ({ error: null }); q.then = (ok: (v: unknown) => unknown) => ok({ data: [], error: null }); return q }
// Who may pass the owner gate is tested in lib/staff/team3-lock.test.ts; here the signed-in user is the owner.
vi.mock('@/lib/staff/team-actor', async orig => (await import('@/lib/staff/test-owner')).ownerGates(orig))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) } }) }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b' }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => t !== 'pos_timesheets' ? noRows() : ({ insert: (r: Record<string, unknown>) => { saved.push(r); return { select: () => ({ single: async () => ({ data: r, error: null }) }) } } }) } }))
const { POST } = await import('./route')
const post = (body: unknown) => POST(new Request('http://x/api/staff/timesheets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), {} as never)
beforeEach(() => { saved.length = 0 })

describe('a manual timesheet entry', () => {
  it('9 to 5 typed is 9 to 5 at the venue', async () => {
    expect((await post({ clock_in: '2026-12-23T09:00:00', clock_out: '2026-12-23T17:00:00', break_minutes: 30 })).status).toBe(201)
    expect(saved[0]).toMatchObject({ clock_in: '2026-12-22T22:00:00.000Z', clock_out: '2026-12-23T06:00:00.000Z', hours_worked: 7.5 })
  })
  it('a time that already has a zone is left alone', async () => {
    await post({ clock_in: '2026-12-23T09:00:00Z', clock_out: '2026-12-23T10:00:00Z' })
    expect(saved[0].clock_in).toBe('2026-12-23T09:00:00.000Z')
  })
  it('a clock-out before the clock-in is refused in words, not saved as zero hours', async () => {
    const r = await post({ clock_in: '2026-12-23T17:00:00', clock_out: '2026-12-23T09:00:00' })
    expect(r.status).toBe(400)
    expect(saved).toHaveLength(0)
  })
})
