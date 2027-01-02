import { beforeEach, describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ t: {} as Record<string, Array<Record<string, unknown>>> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => { const w: Array<[string, unknown]> = []; const q: Record<string, unknown> = {}; for (const k of ['select', 'order', 'limit']) q[k] = () => q; q.eq = (a: string, b: unknown) => { w.push([a, b]); return q }; q.maybeSingle = async () => ({ data: (h.t[t] ?? []).find(r => w.every(([a, b]) => r[a] === b)) ?? null, error: null }); return q } } }))
import { readFileSync } from 'node:fs'
import { managerBid } from './manager-bid'

const member = (role: string, is_active = true) => ({ business_id: 'B', auth_user_id: 'm', role, is_active, permissions: {} })
beforeEach(() => { h.t = { businesses: [{ id: 'A', user_id: 'o', is_active: true }, { id: 'B', user_id: 'x', is_active: true }], pos_users: [], user_active_business: [{ user_id: 'o', business_id: 'A' }, { user_id: 'm', business_id: 'B' }] } })
describe('who may use the marketing and memory pages', () => {
  it('the owner, for the open shop', async () => expect(await managerBid('o')).toBe('A'))
  it('a manager the owner linked', async () => { h.t.pos_users = [member('manager')]; expect(await managerBid('m')).toBe('B') })
  it('not a cashier, a removed manager or a stranger, though that shop is open for them', async () => {
    for (const p of [[member('cashier')], [member('staff')], [member('manager', false)], []]) { h.t.pos_users = p; expect(await managerBid('m')).toBeNull() }
  })
  it('an owner whose open shop is not theirs gets their own', async () => { h.t.user_active_business = [{ user_id: 'o', business_id: 'B' }]; expect(await managerBid('o')).toBe('A') })
  it('the seven routes ask it, and none takes the open shop on trust', () => {
    for (const f of ['marketing/campaigns', 'marketing/audience-counts', 'marketing/aria-generate', 'marketing/templates', 'aria/memory', 'aria/memory/seed-onboarding', 'aria/ask/escalate']) {
      const s = readFileSync(`src/app/api/${f}/route.ts`, 'utf8'); expect(s, f).toContain('managerBid('); expect(s, f).not.toContain('user_active_business')
    }
  })
})
