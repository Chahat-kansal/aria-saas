import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, writesTo } from '@/app/api/pos/lr5-fake-db'

// SCAM-FIX-1 P6 — pos_audit_log held 0 rows in production. Root cause (reproduced live, rolled back):
// its RLS has a SELECT-only policy, so the session-client insert in writeAuditLog was rejected with
// 42501 and the discarded { error } hid it. The writer now inserts through the ADMIN client and
// reports the error; staff attribution only for a pos user of the same business.
// MUTATION CHECKS: (a) insert through the passed session client again → 'goes through the admin
// client' red; (b) ignore the error → 'reports a failed write' red; (c) tillStaffId skips the
// business check → 'foreign pos user' red.

const sessionWrites: unknown[] = []
const session = { from: (t: string) => ({ insert: async (p: unknown) => { sessionWrites.push({ t, p }); return { data: null, error: { code: '42501', message: 'rls' } } } }) }
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/app/api/pos/lr5-fake-db')).fakeDb() }))

import { writeAuditLog, tillStaffId } from './check-permission'
import { fakeDb } from '@/app/api/pos/lr5-fake-db'

const PU = '22222222-2222-4222-8222-222222222222'
beforeEach(() => { reset(); sessionWrites.length = 0 })

describe('writeAuditLog', () => {
  it('goes through the admin client, not the RLS-bound session client', async () => {
    const ok = await writeAuditLog(session as never, { business_id: 'b1', action: 'refund', amount: 12, pos_user_id: PU, performed_by: 'u1' })
    expect(ok).toBe(true)
    expect(sessionWrites).toHaveLength(0)
    expect(writesTo('pos_audit_log', 'insert')[0].payload).toMatchObject({ business_id: 'b1', action: 'refund', amount: 12, pos_user_id: PU })
  })
  it('reports a failed write instead of swallowing it', async () => {
    state.errors['pos_audit_log:insert'] = { message: 'boom' }
    expect(await writeAuditLog(session as never, { business_id: 'b1', action: 'void' })).toBe(false)
  })
})

describe('tillStaffId', () => {
  beforeEach(() => { state.tables.pos_users = [{ id: PU, business_id: 'b1', is_active: true, name: 'Ana', role: 'cashier' }] })
  it('a pos user of this business is attributed', async () => {
    expect(await tillStaffId(fakeDb() as never, 'b1', PU)).toBe(PU)
  })
  it('a foreign pos user, junk, or "owner" is not', async () => {
    expect(await tillStaffId(fakeDb() as never, 'b2', PU)).toBeNull()
    expect(await tillStaffId(fakeDb() as never, 'b1', 'owner')).toBeNull()
    expect(await tillStaffId(fakeDb() as never, 'b1', 42)).toBeNull()
  })
})
