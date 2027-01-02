/** BEAT-THEM-1 — nothing without a yes, nothing from a small group, one voice an owner, and leaving takes the figures away. */
import { beforeEach, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/aria/revenue-snapshot', () => ({ getRevenueForRange: async () => ({ revenue: 1249, transaction_count: 100 }) }))
vi.mock('./load', () => ({ WINDOW: 28, loadComparison: async () => ({ group: 'cafe', plural: 'cafés', lines: [{ key: 'goods', yours: 41.6 }, { key: 'labour', yours: 20.2 }, { key: 'rent', yours: null }] }) }))
import { peerAnswer, refreshSharing, setSharing } from './peers'
import { MIN_PEERS, normaliseSharing, peerLines } from './peers-rules'

const NOW = new Date('2027-01-10T00:00:00Z'), ME = 'me', shop = (i: number, o: Record<string, unknown> = {}) => ({ business_id: 's' + i, agent_type: 'peer_sharing', enabled: false, updated_at: '2027-01-0' + (1 + (i % 8)) + 'T00:00:00.000Z', config: { on: true, since: 'x', group: 'cafe', figures: { goods: 28 + i, labour: 25, rent: null, basket: 12 }, at: '2027-01-05T00:00:00Z', ...o } })
const seed = (n: number) => { h.db = schemaDb({ agent_settings: Array.from({ length: n }, (_, i) => shop(i)), businesses: [{ id: ME, name: 'Me', user_id: 'u-me', is_active: true }, ...Array.from({ length: n }, (_, i) => ({ id: 's' + i, name: 'Secret ' + i, user_id: 'u' + i, is_active: true }))] }) }
beforeEach(() => seed(MIN_PEERS))
it('without a yes: what would be given, and nothing about anybody', async () => expect(await peerAnswer(ME, true, NOW)).toMatchObject({ on: false, shops: 0, lines: [], gives: { goods: 42, labour: 20, rent: null, basket: 12 } }))
it('with a yes and enough owners: group figures, and no name or id', async () => { await setSharing(ME, true, NOW); const a = await peerAnswer(ME, true, NOW); expect(a.shops).toBe(8); expect(a.lines.map(l => [l.key, l.yours, l.shops])).toEqual([['goods', 42, 8], ['labour', 20, 8], ['basket', 12, 8]]); expect(a.lines[0]).toMatchObject({ low: 30, middle: 32, high: 34, says: 'Higher than most of the 8 shops in your group.' }); expect(JSON.stringify(a)).not.toMatch(/Secret|"s\d|u\d/) })
it('one owner short shows nothing', async () => { seed(MIN_PEERS - 1); await setSharing(ME, true, NOW); expect(await peerAnswer(ME, true, NOW)).toMatchObject({ shops: 7, lines: [] }) })
it('six shops of one owner are one voice; my own other shop is not a peer; old figures and other kinds are out', async () => {
  await setSharing(ME, true, NOW); const b = h.db.tables.businesses, s = h.db.tables.agent_settings; b.find(x => x.id === 's0')!.user_id = 'u1'; expect((await peerAnswer(ME, true, NOW)).shops).toBe(7); b.find(x => x.id === 's2')!.user_id = 'u-me'; expect((await peerAnswer(ME, true, NOW)).shops).toBe(6)
  Object.assign(s.find(x => x.business_id === 's3')!, shop(3, { at: '2026-11-01T00:00:00Z' })); Object.assign(s.find(x => x.business_id === 's4')!, shop(4, { group: 'pub' })); expect((await peerAnswer(ME, true, NOW)).shops).toBe(4)
})
it('leaving deletes the figures, and the weekly run does not bring them back', async () => { await setSharing(ME, true, NOW); await setSharing(ME, false, NOW); const mine = () => h.db.tables.agent_settings.find(x => x.business_id === ME)!.config; expect(mine()).toEqual(normaliseSharing(null)); expect(await refreshSharing(NOW)).toEqual({ shops: 8, failed: 0 }); expect(mine()).toEqual(normaliseSharing(null)) })
it('too few with the same figure is not shown', () => expect(peerLines({ goods: 1, labour: 1, rent: 1, basket: 1 }, Array.from({ length: 9 }, (_, i) => ({ goods: i, labour: i < 7 ? i : null, rent: null, basket: null }))).map(l => l.key)).toEqual(['goods']))
