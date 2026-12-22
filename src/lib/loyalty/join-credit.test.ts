// STEAL-1 P1 — a name is recorded only when the record names one, and "came back" means a later day.
// MUTATION CHECK (recorded in docs/aria/RUN-STEAL-1.md): `people.size === 1` -> `people.size >= 1` goes red.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeRecordingSupabase, has, type Call, type Result } from '@/lib/aria/test-fakes/recording-supabase'
import { buildJoinReport, decideCredit, readCredit } from './join-credit'

const h = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: h.from } }))
import { joinCreditFields } from './join-credit-store'
import { normaliseExtras } from './extras-settings'

const now = new Date('2026-12-23T02:00:00Z')
const shift = (id: string | null, hoursAgo = 2, legacy: string | null = null) =>
  ({ staff_member_id: id, staff_id: legacy, clock_in: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString() })
const base = { channel: 'till' as const, tillUser: null, tillClaim: null, openShifts: [], now }

describe('decideCredit', () => {
  it('credits the person signed in at the till, by staff record when linked', () => {
    expect(decideCredit({ ...base, tillClaim: 'u1', tillUser: { id: 'u1', staff_member_id: 's1' } }).staff).toEqual({ kind: 'staff_member', id: 's1' })
    expect(decideCredit({ ...base, tillClaim: 'u1', tillUser: { id: 'u1', staff_member_id: null } }).staff).toEqual({ kind: 'pos_user', id: 'u1' })
  })
  it('never hands the owner\'s sign-up to the one person on shift', () => {
    expect(decideCredit({ ...base, tillClaim: 'owner', openShifts: [shift('s1')] })).toMatchObject({ basis: 'owner_login', staff: null })
  })
  it('an id that did not check out stays unknown, even with one person on shift', () => {
    expect(decideCredit({ ...base, tillClaim: 'forged', openShifts: [shift('s1')] })).toMatchObject({ basis: 'unknown', staff: null })
  })
  it('one person clocked in is credited, and the basis says why', () => {
    expect(decideCredit({ ...base, openShifts: [shift('s1'), shift('s1', 5)] })).toMatchObject({ basis: 'only_person_on_shift', staff: { id: 's1' } })
  })
  it('two people, one unnamed legacy person, or nobody: unknown', () => {
    expect(decideCredit({ ...base, openShifts: [shift('s1'), shift('s2')] })).toMatchObject({ basis: 'unknown', staff: null })
    expect(decideCredit({ ...base, openShifts: [shift('s1'), shift(null, 2, 'old')] }).staff).toBeNull()
    expect(decideCredit({ ...base, openShifts: [shift(null, 2, 'old')] }).staff).toBeNull()
    expect(decideCredit(base).staff).toBeNull()
  })
  it('a forgotten clock-out is not a person on shift', () => {
    expect(decideCredit({ ...base, openShifts: [shift('s1', 40)] }).staff).toBeNull()
  })
})

describe('buildJoinReport', () => {
  const credit = (id: string, basis = 'till_login') => ({ join_credit: { v: 1, channel: 'till', basis, staff: { kind: 'staff_member', id }, at: '' } })
  const m = (id: string, custom_fields: unknown, source: string | null = null) => ({ id, created_at: '2026-12-01T01:00:00Z', source, custom_fields })
  const names = new Map([['staff_member:z', 'Zoe'], ['staff_member:a', 'Ana']])
  it('counts later days only, and lists people by name not by number', () => {
    const r = buildJoinReport(
      [m('c1', credit('z')), m('c2', credit('z')), m('c3', credit('a')), m('c4', null, 'loyalty_enrol'), m('c5', null, 'square'), m('c6', credit('gone'))],
      [{ customer_id: 'c1', created_at: '2026-12-01T03:00:00Z' }, // the visit they joined on
        { customer_id: 'c1', created_at: '2026-12-05T03:00:00Z' }, { customer_id: 'c1', created_at: '2026-12-09T03:00:00Z' }],
      names, 'Australia/Melbourne')
    expect(r.staff.map(s => s.name)).toEqual(['Ana', 'Zoe'])
    expect(r.staff[1]).toMatchObject({ joined: 2, came_back: 1, later_purchases: 2 })
    expect(r.staff[0]).toMatchObject({ joined: 1, came_back: 0, later_purchases: 0 })
    expect(r.on_their_own.joined).toBe(1)
    expect(r.no_record.joined).toBe(1)
    expect(r.not_named.joined).toBe(1) // credited to a record that no longer exists: not renamed, not dropped
  })
  it('uses the venue day, not the UTC day', () => {
    // 1 Dec 23:30 and 2 Dec 08:30 in Melbourne are both 1 Dec in UTC.
    const r = buildJoinReport([{ id: 'c1', created_at: '2026-12-01T12:30:00Z', source: null, custom_fields: credit('a') }],
      [{ customer_id: 'c1', created_at: '2026-12-01T21:30:00Z' }], names, 'Australia/Melbourne')
    expect(r.staff[0].came_back).toBe(1)
  })
  it('ignores a malformed stamp', () => { expect(readCredit({ join_credit: { v: 9 } })).toBeNull(); expect(readCredit('x')).toBeNull() })
})

describe('joinCreditFields', () => {
  const USER = '11111111-1111-4111-8111-111111111111'
  let calls: Call[]
  const db = (answer: (c: Call) => Result) => { const f = makeRecordingSupabase(answer); calls = f.calls; h.from.mockImplementation(f.client.from) }
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
  it('is on by default, scoped to the business, and checks the till user is real', async () => {
    db(c => ({ data: c.table === 'pos_users' ? { id: USER, staff_member_id: 's1' } : null, error: null }))
    expect((await joinCreditFields('b1', 'till', USER)).custom_fields?.join_credit.staff).toEqual({ kind: 'staff_member', id: 's1' })
    const q = calls.find(c => c.table === 'pos_users')!
    expect(has(q, 'eq', 'business_id', 'b1') && has(q, 'eq', 'is_active', true)).toBe(true)
  })
  it('records nothing when the owner turned it off', async () => {
    db(c => ({ data: c.table === 'agent_settings' ? { config: { join_credit: { enabled: false } }, updated_at: 'x' } : null, error: null }))
    expect(await joinCreditFields('b1', 'till', USER)).toEqual({})
    expect(calls.map(c => c.table)).toEqual(['agent_settings'])
  })
  it('a failed or hanging read never stops the member being saved', async () => {
    db(() => ({ data: null, error: { message: 'down' } }))
    expect(await joinCreditFields('b1', 'till', USER)).toEqual({})
    vi.useFakeTimers()
    h.from.mockImplementation(() => { const p: unknown = new Proxy({}, { get: (_t, k) => (k === 'then' ? () => {} : () => (k === 'maybeSingle' ? new Promise(() => {}) : p)) }); return p })
    const p = joinCreditFields('b1', 'till', USER)
    await vi.advanceTimersByTimeAsync(1_300)
    expect(await p).toEqual({})
    vi.useRealTimers()
  })
  it('the booking extra stays off until switched on', () => {
    expect(normaliseExtras(null)).toEqual({ join_credit: { enabled: true }, booking_boost: { enabled: false } })
  })
})
