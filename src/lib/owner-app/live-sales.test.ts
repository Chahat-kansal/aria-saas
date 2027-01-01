// MS-WATCH (M96) — each sale in a line, and the push that is off until the owner turns it on.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
type Row = Record<string, unknown>
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, sent: [] as Array<[string, Record<string, unknown>, string | undefined]>, who: { is_owner: true, role: 'owner', permissions: {} } as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t) } }))
vi.mock('@/lib/push/notifyOwner', () => ({ pushToDevices: async (b: string, m: Record<string, unknown>, u?: string) => { h.sent.push([b, m, u]); return { status: 'sent', delivered: 1, pruned: 0 } } }))
vi.mock('@/lib/money/trading-day', () => ({ salesToday: async () => ({ day: '2027-01-04', start: '2027-01-03T13:00:00.000Z', revenue: 93.5, transaction_count: 2 }) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/owner-app/owner-route', () => ({ ownerRouteContext: async (id: string) => ({ ok: true, userId: 'u', businessId: id }) }))
vi.mock('@/lib/access/membership', async o => ({ ...(await o<object>()), resolveMembership: async () => h.who }))
import { isQuiet, liveText, liveToday, normaliseLive, saveLive, tellAll, tellOne } from './live-sales'
import { GET, POST } from '@/app/api/owner/live/route'

const A = '11111111-1111-4111-8111-111111111111', NOON = new Date('2027-01-04T01:00:00Z') // midday in Melbourne
const sale = (id: string, at: string, o: Row = {}) => ({ id, business_id: A, created_at: at, status: 'completed', served_by: 'Maya', total_amount: 84, table_id: null, order_type: null, source: null, is_training: null, ...o })
const on = (o: Row = {}) => { h.db.tables.agent_settings = [{ business_id: A, agent_type: 'live_sales', config: { on: true, min: 50, quiet_from: '21:00', quiet_to: '07:00', user_id: 'u', told: '2027-01-04T00:55:00.000Z', ...o }, updated_at: 'x' }] }
beforeEach(() => {
  h.sent = []; h.who = { is_owner: true, role: 'owner', permissions: {} }
  h.db = memoryDb({ agent_settings: [], businesses: [{ id: A, slug: 'sip', user_id: 'u', is_active: true }], pos_tables: [{ id: 't4', business_id: A, name: '4', table_number: '4', display_name: null }], pos_online_orders: [{ id: 'o', business_id: A, sale_id: 's3', order_number: 'ONL-7' }],
    pos_sales: [sale('s1', '2027-01-04T00:56:00.000Z', { table_id: 't4' }), sale('s2', '2027-01-04T00:57:00.000Z', { total_amount: 9.5, served_by: null }), sale('s3', '2027-01-04T00:58:00.000Z', { status: 'pending' }), sale('s0', '2027-01-04T00:30:00.000Z', { status: 'refunded', total_amount: -12 })] })
})
describe('the list', () => {
  it('says who, how much and where; what the sale does not say is not made up', async () => {
    const l = await liveToday(A, NOON); expect(l.items.map(i => i.text)).toEqual(['$9.50 was taken. The sale does not say by whom', 'Maya took $84.00, table 4', 'Maya gave back $12.00']); expect([l.revenue, l.sales]).toEqual([93.5, 2])
    expect(liveText(sale('x', '') as never, 'Window seat', null)).toBe('Maya took $84.00, Window seat'); expect(liveText(sale('x', '') as never, null, 'ONL-7')).toBe('Online order ONL-7, $84.00'); expect(liveText(sale('x', '', { served_by: 'sam@cafe.com' }) as never, null, null)).not.toContain('sam')
  })
  const get = () => GET(new Request('http://x?business_id=' + A), undefined as never), post = (b: Row) => POST(new Request('http://x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ business_id: A, on: true, min: 20, quiet_from: '20:00', quiet_to: '08:00', ...b }) }), undefined as never)
  it('a manager sees it only when the owner lets them see reports, and never sets the push', async () => {
    expect((await (await get()).json()).push).toEqual({ on: false, min: 50, quiet_from: '21:00', quiet_to: '07:00' })
    h.who = { is_owner: false, role: 'manager', permissions: {} }; expect((await get()).status).toBe(403)
    h.who = { is_owner: false, role: 'manager', permissions: { can_view_reports: true } }; expect((await (await get()).json()).push).toBeNull(); expect((await post({})).status).toBe(403); h.who = null; expect((await get()).status).toBe(403)
  })
  it('the owner’s limit and hours are kept as set; a bad one is refused', async () => { expect((await (await post({})).json()).push).toEqual({ on: true, min: 20, quiet_from: '20:00', quiet_to: '08:00' }); expect((await post({ quiet_from: '25:00' })).status).toBe(400); expect((await post({ min: -1 })).status).toBe(400) })
})
describe('the push', () => {
  it('is off until it is turned on', async () => { expect(normaliseLive(null).on).toBe(false); expect(await tellOne(A, 'sip', NOON)).toBe('off'); expect(await tellAll(NOON)).toEqual({ shops: 0, sent: 0, failed: 0 }); expect(h.sent).toEqual([]) })
  it('turned on: only from the amount set, to the owner’s own phone, and each sale once', async () => {
    on(); expect(await tellAll(NOON)).toEqual({ shops: 1, sent: 1, failed: 0 }); expect(h.sent).toEqual([[A, { title: 'Maya took $84.00, table 4', body: 'Tap to see today’s sales.', url: '/owner/sip/live', tag: 'live-sales' }, 'u']])
    expect(await tellOne(A, 'sip', NOON)).toBe('none'); expect(h.sent).toHaveLength(1)
  })
  it('many at once are one message', async () => { on({ min: 0 }); await tellOne(A, 'sip', NOON); expect(h.sent).toHaveLength(1); expect(h.sent[0][1].title).toBe('2 sales') })
  it('nothing in the quiet hours, and they are not saved up for the morning', async () => {
    on({ quiet_from: '11:00', quiet_to: '13:00' }); expect(await tellOne(A, 'sip', NOON)).toBe('quiet'); on({ ...(h.db.tables.agent_settings[0].config as Row), quiet_from: '01:00', quiet_to: '02:00' }); expect(await tellOne(A, 'sip', NOON)).toBe('none'); expect(h.sent).toEqual([])
    expect([isQuiet({ quiet_from: '21:00', quiet_to: '07:00' }, '23:10'), isQuiet({ quiet_from: '21:00', quiet_to: '07:00' }, '06:59'), isQuiet({ quiet_from: '21:00', quiet_to: '07:00' }, '07:00'), isQuiet({ quiet_from: '00:00', quiet_to: '00:00' }, '03:00')]).toEqual([true, true, false, false])
  })
  it('turned on now: this morning’s sales are not told', async () => { await saveLive(A, 'u', { on: true, min: 0, quiet_from: '21:00', quiet_to: '07:00' }, NOON); expect(await tellOne(A, 'sip', NOON)).toBe('none') })
  it('a shop with a new owner is told nothing', async () => { on(); h.db.tables.businesses[0].user_id = 'someone-else'; expect((await tellAll(NOON)).sent).toBe(0); expect(h.sent).toEqual([]) })
})
