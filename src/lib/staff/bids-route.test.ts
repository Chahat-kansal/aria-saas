import { beforeEach, describe, expect, it, vi } from 'vitest'
/**
 * TEAM-2 — /api/staff/bids as a route: who may ask it, what it answers, and that another business's people and skills are out of reach.
 * MUTATION CHECKS (each red, see RUN-TEAM-2.md): drop the owner check on GET; drop the business check on the person; drop it on the skill.
 */
const h = vi.hoisted(() => ({ user: 'owner1' as string | null }))
vi.mock('@/lib/supabase-admin', async () => { const m = await import('./test-db'); return { supabaseAdmin: { from: m.from, storage: m.storage } } })
vi.mock('@/lib/supabase-server', async () => { const m = await import('./test-db'); return { createServerSupabaseClient: () => ({ from: m.from, auth: { getUser: async () => ({ data: { user: h.user ? { id: h.user } : null } }) } }) } })
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async (_s: unknown, id: string) => (id === 'owner1' || id === 'till' ? 'b1' : null) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('./cover', async o => ({ ...(await o<typeof import('./cover')>()), costFor: async (_b: string, _g: unknown, ids: string[]) => new Map(ids.map(i => [i, i === 's1' ? 20000 : null])) }))
import * as route from '@/app/api/staff/bids/route'
import { createRequest } from './shift-requests-store'
import { B, db, seed, type Row } from './test-db'

const call = async (m: 'GET' | 'POST', q = '', body?: unknown) => { const r = await (route[m] as (r: Request) => Promise<Response>)(new Request('http://x/api/staff/bids' + q, { method: m, ...(body ? { body: JSON.stringify(body) } : {}) })); return { status: r.status, j: await r.json() as Row } }
const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)
beforeEach(() => {
  seed(); h.user = 'owner1'
  for (const p of db.t.staff_members) p.staff_member_skills = []
  db.t.staff_skills = [{ id: 'k1', business_id: B, name: 'Coffee' }, { id: 'kx', business_id: 'other', name: 'Theirs' }]
  db.t.staff_member_skills = []
  db.t.staff_members.push({ id: 'far', business_id: 'other', first_name: 'Not', last_name: 'Ours', status: 'active', user_id: null })
  db.t.staff_shifts = [{ id: 'o1', business_id: B, staff_member_id: null, staff_name: null, start_time: day + 'T01:00:00Z', end_time: day + 'T06:00:00Z', role: 'Barista', status: 'open', notes: null, break_minutes: 0 }]
})
describe('/api/staff/bids', () => {
  it('is the owner’s only: not a stranger, not a till login, not staff', async () => {
    for (const [u, code] of [[null, 401], ['till', 403], ['u1', 403]] as const) { h.user = u; expect((await call('GET')).status).toBe(code); expect((await call('GET', '?id=o1')).status).toBe(code); expect((await call('POST', '', { skill: 'Till' })).status).toBe(code) }
    expect(db.t.staff_skills).toHaveLength(2)
  })
  it('answers who asked, with an unknown cost said as unknown', async () => {
    await createRequest(B, 's1', { kind: 'claim', shift_id: 'o1', message: 'keen' }); await createRequest(B, 's2', { kind: 'claim', shift_id: 'o1' })
    const { status, j } = await call('GET', '?id=o1')
    expect(status).toBe(200); expect((j.bids as Row[]).map(b => [b.name, b.cost_cents, b.message])).toEqual([['Sam Lee', 20000, 'keen'], ['Alex Wu', null, null]])
    expect((await call('GET', '?id=gone')).status).toBe(404)
  })
  it('lists this business’s skills and people, adds a skill once, and gives or takes one', async () => {
    const { j } = await call('GET')
    expect((j.skills as Row[]).map(s => s.name)).toEqual(['Coffee']); expect((j.people as Row[]).map(p => p.id)).not.toContain('far')
    expect((await call('POST', '', { skill: 'Latte art' })).status).toBe(201)
    expect((await call('POST', '', { staff_id: 's1', skill_id: 'k1', has: true })).status).toBe(200); expect(db.t.staff_member_skills).toHaveLength(1)
    expect((await call('POST', '', { staff_id: 's1', skill_id: 'k1', has: false })).status).toBe(200); expect(db.t.staff_member_skills).toHaveLength(0)
    expect((await call('POST', '', { staff_id: 's1' })).status).toBe(400)
  })
  it('another business’s person or skill is not found', async () => {
    expect((await call('POST', '', { staff_id: 'far', skill_id: 'k1', has: true })).status).toBe(404)
    expect((await call('POST', '', { staff_id: 's1', skill_id: 'kx', has: true })).status).toBe(404)
    expect(db.t.staff_member_skills).toHaveLength(0)
  })
})
