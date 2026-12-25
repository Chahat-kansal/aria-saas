import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/** A small database that keeps the two rules that matter: ids and (rule, sale) are unique. */
const db = vi.hoisted(() => ({ rows: {} as Record<string, Array<Record<string, unknown>>>, fail: null as string | null }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (t: string) => {
      const q: Record<string, unknown> = {}, where: Array<(r: Record<string, unknown>) => boolean> = []
      const found = () => (db.rows[t] ?? []).filter(r => where.every(w => w(r)))
      for (const k of ['select', 'order', 'limit', 'gt', 'gte', 'range']) q[k] = () => q
      q.eq = (c: string, v: unknown) => { where.push(r => r[c] === v); return q }
      q.maybeSingle = async () => ({ data: found()[0] ?? null, error: null })
      q.then = (ok: (v: unknown) => unknown) => ok({ data: found(), count: found().length, error: null })
      q.insert = async (r: Record<string, unknown>) => {
        if (db.fail === t) return { error: { code: 'XX', message: 'down' } }
        const all = (db.rows[t] ??= []), key = t === 'loyalty_rule_awards' ? ['rule_id', 'sale_id'] : ['id']
        if (all.some(x => key.every(k => x[k] === r[k]))) return { error: { code: '23505', message: 'duplicate' } }
        all.push(r); return { error: null }
      }
      return q
    },
  },
}))
const award = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@/lib/loyalty/award-ledger', () => ({ awardPointsViaLedger: award }))
const BIZ = '11111111-1111-4111-8111-111111111111', R1 = '22222222-2222-4222-8222-222222222222', R2 = '33333333-3333-4333-8333-333333333333'
vi.mock('./app-settings', () => ({ loadApp: async () => ({ card: { on: true, every: 3, rewards: [R1, R2], since: '2026-01-01T00:00:00Z' } }) }))

import { giftExpiry, idFrom, issueGift, ONLINE_NOTE } from './gifts'
import { paidFromNote } from '@/lib/pos/gift-card-money'
import { cardNow, visitsOf } from './visit-card'
import { claimCard } from './visit-card-store'
import { orderFromToken, riderClosed, riderToken } from './rider'
import { tilesAround } from './map-tiles'

const pay = (over = {}) => ({ id: 'pi_1', status: 'succeeded', amount_received: 2500, currency: 'aud', metadata: { kind: 'gift_card', business_id: BIZ, recipient: 'Sam', message: 'Happy birthday', from: 'Alex' }, ...over }) as Parameters<typeof issueGift>[0]
beforeAll(() => { process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-only' })
beforeEach(() => { db.rows = { businesses: [{ id: BIZ, timezone: 'Australia/Melbourne' }] }; db.fail = null; award.mockClear() })

describe('a gift card bought online', () => {
  it('one payment makes one card, however often we are told about it', async () => {
    const a = await issueGift(pay()), b = await issueGift(pay())
    expect(a).toEqual(b); expect(a.ok).toBe(true)
    expect(db.rows.pos_gift_cards).toHaveLength(1); expect(db.rows.gift_card_transactions).toHaveLength(1)
    expect(db.rows.pos_gift_cards![0]).toMatchObject({ balance: 25, initial_balance: 25, recipient_name: 'Sam', personal_message: 'Happy birthday\nFrom Alex' })
  })
  it('no payment, no card; and the amount is what was paid, not what was asked', async () => {
    for (const p of [{ status: 'processing' }, { amount_received: 0 }, { currency: 'usd' }, { metadata: { kind: 'online_order', business_id: BIZ } }]) expect((await issueGift(pay(p))).ok).toBe(false)
    expect(db.rows.pos_gift_cards ?? []).toHaveLength(0)
  })
  it('a card without its ledger line is finished by the next try, not made twice', async () => {
    db.fail = 'gift_card_transactions'; expect(await issueGift(pay())).toMatchObject({ ok: false, retry: true })
    db.fail = null; expect((await issueGift(pay())).ok).toBe(true)
    expect(db.rows.pos_gift_cards).toHaveLength(1); expect(db.rows.gift_card_transactions).toHaveLength(1)
  })
  it('lasts three years or more, and is not counted as the card machine\'s money', () => {
    expect(giftExpiry('2026-12-26', null) >= '2029-12-26').toBe(true); expect(giftExpiry('2026-12-26', 12) >= '2029-12-26').toBe(true)
    expect(giftExpiry('2024-02-29', 36)).toBe('2027-03-01'); expect(giftExpiry('2026-12-26', 60) >= '2031-12-26').toBe(true)
    expect(paidFromNote(ONLINE_NOTE + '. pi_1')).toBeNull(); expect(idFrom('a')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})

describe('the visit card', () => {
  const day = (n: number) => ({ id: 's' + n, business_id: BIZ, customer_id: 'c', status: 'completed', created_at: `2026-02-${String(n).padStart(2, '0')}T02:00:00Z` })
  const rules = [{ id: 'scr', business_id: BIZ, is_active: true, rule_type: 'scratch', threshold_value: 3, config: {} }, { id: R1, business_id: BIZ, is_active: true, rule_type: 'redemption', threshold_value: 150, config: { name: 'Any pastry' } }, { id: R2, business_id: BIZ, is_active: true, rule_type: 'redemption', threshold_value: 200, config: { name: 'Free flat white' } }]
  it('a split bill is one visit', () => { expect(visitsOf([{ id: 'a', day: '1' }, { id: 'b', day: '1' }, { id: 'c', day: '2' }]).map(v => v.id)).toEqual(['a', 'c']) })
  it('opens only when full, pays the reward\'s own price in points, and only once', async () => {
    db.rows = { ...db.rows, loyalty_reward_rules: rules, pos_sales: [day(1), day(2)] }
    expect(await claimCard(BIZ, 'c')).toMatchObject({ ok: false, status: 409 }); expect(award).not.toHaveBeenCalled()
    db.rows.pos_sales!.push(day(3))
    expect(await claimCard(BIZ, 'c')).toMatchObject({ ok: true, label: 'Any pastry', points: 150 })
    expect(await claimCard(BIZ, 'c')).toMatchObject({ ok: false }); expect(award).toHaveBeenCalledTimes(1)
  })
  it('two taps at the same moment pay once', async () => {
    db.rows = { ...db.rows, loyalty_reward_rules: rules, pos_sales: [day(1), day(2), day(3)] }
    const two = await Promise.all([claimCard(BIZ, 'c'), claimCard(BIZ, 'c')])
    expect(two.filter(x => x.ok)).toHaveLength(1); expect(award).toHaveBeenCalledTimes(1)
  })
  it('the second card is the second reward, for everyone: no luck in it', async () => {
    db.rows = { ...db.rows, loyalty_reward_rules: rules, pos_sales: [1, 2, 3, 4, 5, 6].map(day) }
    await claimCard(BIZ, 'c'); expect(await claimCard(BIZ, 'c')).toMatchObject({ ok: true, label: 'Free flat white', points: 200 })
    expect(cardNow([], 3, 0)).toMatchObject({ waiting: 0, number: 1, on: [] })
  })
})

describe('the rider link', () => {
  const id = '44444444-4444-4444-8444-444444444444'
  it('opens its own order and no other', () => {
    expect(orderFromToken(riderToken(id))).toBe(id)
    expect(orderFromToken(id + '.' + riderToken(R1).split('.')[1])).toBeNull(); expect(orderFromToken(id)).toBeNull(); expect(orderFromToken('')).toBeNull()
  })
  it('stops when the delivery is over', () => {
    const now = Date.parse('2026-12-26T10:00:00Z'), o = { status: 'ready', created_at: '2026-12-26T09:00:00Z', fulfillment_type: 'delivery' }
    expect(riderClosed(o, now)).toBe(false); expect(riderClosed({ ...o, status: 'completed' }, now)).toBe(true); expect(riderClosed({ ...o, fulfillment_type: 'pickup' }, now)).toBe(true); expect(riderClosed({ ...o, created_at: '2026-12-25T09:00:00Z' }, now)).toBe(true)
  })
  it('the point is in the middle of the map', () => {
    const t = tilesAround(-37.8136, 144.9631, 15, 340, 220)
    expect(t.some(x => x.left <= 170 && x.left + 256 > 170 && x.top <= 110 && x.top + 256 > 110)).toBe(true)
    expect(t[0]).toMatchObject({ z: 15 }); expect(t.length).toBeLessThanOrEqual(9)
  })
})
