import { beforeEach, describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ doc: null as unknown, convs: [] as unknown[], filters: [] as unknown[][], owner: true, ledger: 0 }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => { const q: Record<string, unknown> = { then: (ok: (x: unknown) => unknown) => Promise.resolve({ data: h.convs, error: null }).then(ok) }; for (const m of ['select', 'order', 'limit']) q[m] = () => q; for (const m of ['eq', 'is', 'gte']) q[m] = (...a: unknown[]) => { h.filters.push([m, ...a]); return q }; return q } } }))
vi.mock('@/lib/inbox/store', () => ({ loadDoc: async () => ({ config: h.doc, updatedAt: null }), mutateDoc: async (_b: string, _t: string, n: (x: unknown) => unknown, f: (d: unknown) => { doc: unknown; result: unknown }) => { const r = f(n(h.doc)); h.doc = r.doc; return r } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/artifacts/data-ledger', () => ({ defaultLedgerSources: () => ({}), buildArtifactLedger: async () => { h.ledger++; return { ledger: { figures: { takings_today: { key: 'takings_today', label: 'Takings — today', value: null, unit: 'AUD', source_id: 's', as_of: null } } }, turn: { entries: () => [] } } } }))
vi.mock('@/lib/owner-app/owner-route', () => ({ ownerRouteContext: async () => ({ ok: true, userId: 'u', businessId: 'b' }) }))
vi.mock('@/lib/access/membership', async o => ({ ...(await o<object>()), resolveMembership: async () => ({ is_owner: h.owner, role: h.owner ? 'owner' : 'manager', permissions: {} }) }))
import { GET, POST } from '@/app/api/aria/home-tiles/route'
import { figureAsked, offerFrom } from './habit'
import { loadHomeTiles } from './load'

const no = { keys: [], no: [] }, ask = (text: string, day: string) => ({ text, day }), NOW = Date.parse('2027-01-02T03:00:00Z')
const post = async (b: object) => POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ business_id: 'b', ...b }) }), { params: {} } as never)
beforeEach(() => { h.doc = null; h.convs = []; h.filters = []; h.owner = true; h.ledger = 0 })

describe('M56 which number a question asks for', () => {
  it.each([['How much did we take today?', 'takings_today'], ['what’s our sales today', 'takings_today'], ['Show me today’s takings please', 'takings_today'], ['how many sales today', 'sales_count_today'], ['revenue this week', 'takings_week_to_date'], ['how much have we made this month so far', 'takings_month_to_date'], ['wages last 7 days', 'labour_cost_7d'], ['what is low on stock?', 'low_stock_lines'], ['how many loyalty members do we have', 'loyalty_members']])('%s', (q, k) => expect(figureAsked(q)).toBe(k))
  it.each(['How did the lattes go today', 'sales today vs last week', 'why are sales down this week', 'how much money do we have', 'what are our sales', 'how is the stock', 'wages today', 'email me today’s sales', 'sales this week and this month', 'is it worth opening Sundays'])('not one: %s', q => expect(figureAsked(q)).toBeNull())
})
describe('the offer', () => {
  const three = [ask('sales today', '1'), ask('how much did we take today', '2'), ask('today’s takings?', '2')]
  it('after three times over two days, however it was worded', () => { expect(offerFrom(three, no)).toEqual({ key: 'takings_today', times: 3 }) })
  it('not for two, not for three in one sitting, not when pinned or turned down', () => {
    expect(offerFrom(three.slice(0, 2), no)).toBeNull(); expect(offerFrom(three.map(a => ({ ...a, day: '1' })), no)).toBeNull()
    expect(offerFrom(three, { keys: ['takings_today'], no: [] })).toBeNull(); expect(offerFrom(three, { keys: [], no: ['takings_today'] })).toBeNull()
  })
  it('reads only this person’s own chats, never a private or deleted one, and pins nothing by itself', async () => {
    const m = (t: string) => ({ role: 'user', content: 'sales today', ts: t })
    h.convs = [{ messages: [m('2026-12-30T01:00:00Z'), { role: 'assistant', content: 'sales today' }, m('2026-12-31T01:00:00Z'), m('2027-01-01T01:00:00Z'), m('2026-10-01T01:00:00Z')], last_message_at: '2027-01-01T01:00:00Z' }]
    const d = await loadHomeTiles('b', 'u', {}, NOW); expect(d.offer).toMatchObject({ key: 'takings_today', times: 3 }); expect(d.tiles).toEqual([]); expect(h.ledger).toBe(0); expect(h.doc).toBeNull()
    expect(h.filters).toEqual(expect.arrayContaining([['eq', 'user_id', 'u'], ['eq', 'business_id', 'b'], ['eq', 'is_incognito', false], ['is', 'deleted_at', null]]))
  })
})
describe('pinning', () => {
  it('pin, a figure that is not known says so, take off, and no thanks is remembered', async () => {
    await post({ pin: 'takings_today' }); const d = await (await GET(new Request('http://x/?business_id=b'), { params: {} } as never)).json(); expect(d.tiles[0]).toMatchObject({ key: 'takings_today', unknown: true })
    await post({ unpin: 'takings_today' }); await post({ no: 'takings_today' }); expect(h.doc).toEqual({ keys: [], no: ['takings_today'] })
  })
  it('six at most, and only the owner changes them', async () => {
    h.doc = { keys: ['a', 'b', 'c', 'd', 'e', 'f'], no: [] }; expect((await post({ pin: 'g' })).status).toBe(409)
    h.owner = false; expect((await post({ unpin: 'a' })).status).toBe(403); expect((h.doc as { keys: string[] }).keys).toHaveLength(6)
  })
})
