/** MS-GUEST — the week's challenge, bring a friend, and shops nearby. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, made: 0 }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/loyalty/challenges', () => ({ evaluateChallenges: async () => {}, generateChallengesForMember: async () => { h.made++; (h.db.tables.loyalty_challenges as unknown[]).push(ch({ id: 'made' })); return { created: 1 } } }))
import { inviteFor, nearbyShops, refreshChallenges, weekChallenges } from './shop-extras'
import { kmBetween, nearTo, type Place } from './extras'
import { normaliseApp } from './app-doc'

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', C = '33333333-3333-4333-8333-333333333333', ME = '44444444-4444-4444-8444-444444444444'
const iso = (days: number) => new Date(Date.now() + days * 864e5).toISOString()
function ch(o: object) { return { id: 'c', business_id: A, customer_id: ME, title: 'Visit twice this week', description: '', target_count: 2, progress: 1, reward_points: 50, status: 'active', starts_at: iso(-1), expires_at: iso(6), created_at: iso(-1), ...o } }
const shop = (id: string, o: object = {}) => ({ id, name: 'Shop ' + id[0], slug: 's' + id[0], is_active: true, suburb: 'Carlton', city: null, postcode: '3053', lat: -37.8, lng: 144.967, logo_url: null, ...o })
const listed = (id: string, on: boolean) => ({ business_id: id, agent_type: 'cx_app', config: { nearby: { on } } })
const cfg = () => (h.db.tables.pos_loyalty_config as Array<Record<string, unknown>>)[0]
beforeEach(() => { h.made = 0; h.db = schemaDb({
  pos_loyalty_config: [{ business_id: A, program_enabled: true, challenges_enabled: true, challenge_reward_points: 50, referrals_enabled: true, referral_bonus_points: 80, referee_bonus_points: 20 }],
  loyalty_challenges: [], pos_customers: [{ id: ME, business_id: A, name: 'Ana', referral_code: 'ANA1' }], agent_settings: [listed(A, true), listed(B, true), listed(C, false)], businesses: [shop(A), shop(B, { lat: -37.81 }), shop(C)],
}) })

describe('this week’s challenge', () => {
  it('shows what is running, and nothing that has ended, is done, or the owner has switched off', async () => {
    h.db.tables.loyalty_challenges = [ch({ id: 'live' }), ch({ id: 'old', expires_at: iso(-1) }), ch({ id: 'done', status: 'claimed' }), ch({ id: 'theirs', customer_id: B })]
    expect((await weekChallenges(A, ME)).map(c => c.id)).toEqual(['live'])
    cfg().challenges_enabled = false; expect(await weekChallenges(A, ME)).toEqual([])
    cfg().challenges_enabled = true; cfg().program_enabled = false; expect(await weekChallenges(A, ME)).toEqual([])
  })
  it('makes this week’s once: not when it is off, not again after one was finished this week', async () => {
    cfg().challenges_enabled = false; expect(await refreshChallenges(A, ME, null)).toEqual([]); expect(h.made).toBe(0)
    cfg().challenges_enabled = true; expect((await refreshChallenges(A, ME, null)).map(c => c.id)).toEqual(['made']); expect(h.made).toBe(1)
    h.db.tables.loyalty_challenges = [ch({ status: 'claimed', starts_at: iso(-3) })]; expect(await refreshChallenges(A, ME, null)).toEqual([]); expect(h.made).toBe(1)
    h.db.tables.loyalty_challenges = [ch({ status: 'claimed', starts_at: iso(-8) })]; await refreshChallenges(A, ME, null); expect(h.made).toBe(2)
  })
})
describe('bring a friend', () => {
  it('is the loyalty page’s own link and the owner’s own points; off shows nothing', async () => {
    const i = await inviteFor(A, { id: ME, name: 'Ana' })
    expect(i).toMatchObject({ you: 80, friend: 20 }); expect(i!.url).toMatch(new RegExp(`/loyalty/${A}/signin\\?ref=ANA1$`))
    cfg().referrals_enabled = false; expect(await inviteFor(A, { id: ME, name: 'Ana' })).toBeNull()
  })
})
describe('shops nearby', () => {
  it('only shops that chose to be listed, and only in the app of one that did', async () => {
    expect((await nearbyShops(A)).map(s => s.slug)).toEqual(['s2'])
    expect(await nearbyShops(C)).toEqual([])
    expect(normaliseApp({}).nearby.on).toBe(false)
  })
  it('near is 5 km, or the same postcode when a position is missing, and then no distance is said', () => {
    const p = (o: object) => shop(B, o) as unknown as Place, here = shop(A) as unknown as Place
    expect(nearTo(here, [p({ lat: -37.9 })])).toEqual([])
    expect(nearTo(here, [p({ lat: null })])[0].km).toBeNull()
    expect(nearTo(here, [p({ lat: null, postcode: '3000' })])).toEqual([])
    expect(nearTo({ ...here, postcode: null, lat: null }, [p({ postcode: null, lat: null })])).toEqual([])
    expect(kmBetween(here, p({ lat: -37.81 }))).toBeCloseTo(1.11, 1)
  })
})
