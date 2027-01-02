/** MS-GROW 5 — M93h, V10: the trading record comes from the lender pack, a changed figure breaks its code, and the link ends. */
import { readFileSync } from 'fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, pack: null as unknown, asked: [] as unknown[], role: 'owner' }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('./lender-pack', () => ({ loadLenderPack: async (...a: unknown[]) => { h.asked.push(a); return h.pack } }))
vi.mock('@/lib/owner-app/owner-route', () => ({ ownerRouteContext: async () => ({ ok: true, userId: 'u', businessId: B }) }))
vi.mock('@/lib/access/membership', async o => ({ ...(await o<object>()), resolveMembership: async () => (h.role === 'none' ? null : { role: h.role, permissions: { can_view_reports: true }, is_owner: h.role === 'owner' }) }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
import { DELETE, GET, POST } from '@/app/api/money/trading-record/route'
import { checkCode, toRecord } from './trading-record'
import { listRecords, makeRecord, openRecord, stopRecord } from './trading-record-store'

const B = '11111111-1111-4111-8111-111111111111', C = '22222222-2222-4222-8222-222222222222', NOW = new Date('2027-01-02T00:00:00Z')
const month = (label: string, sales: number, days: number) => ({ month: label, label, sales, refunds: 10, transactions: days ? 50 : 0, days, gst: 9, gst_unknown: 0, net: sales - 19, bills: 777, expenses: 888, wages: 999 })
beforeEach(() => { h.asked = []; h.role = 'owner'; h.db = schemaDb({ agent_settings: [] }); h.pack = { business: { name: 'Sip', abn: null, gst: 'Registered' }, made_on: '2027-01-02', from: '2026-11-01', to: '2026-12-31', months: [month('November 2026', 0, 0), month('December 2026', 1000, 26)], totals: { ...month('', 1000, 26), gst_unknown: 2 }, sources: { sales: 'Completed sales.', spending: 'x' }, bills: { list: [{ supplier: 'SECRET' }] }, cash: { balance: 555 }, gaps: ['x'] } })

describe('the record', () => {
  it('has sales and trading days, says its gaps, and nothing about bills, wages or the bank', () => {
    const r = toRecord(h.pack as never); expect(r.months[1]).toEqual({ label: 'December 2026', sales: 1000, refunds: 10, gst: 9, net: 981, transactions: 50, days: 26 }); expect(JSON.stringify(r)).not.toMatch(/777|888|999|SECRET|555/)
    expect(r.gaps.join(' ')).toMatch(/No sales are recorded in November 2026/); expect(r.gaps.join(' ')).toMatch(/2 sales have no GST/); expect(r.gaps.join(' ')).toMatch(/No ABN/)
  })
  it('any changed figure or name changes the code; the order it was stored in does not', () => {
    const r = toRecord(h.pack as never), c = checkCode(r); expect(c).toMatch(/^([0-9A-F]{4}-){3}[0-9A-F]{4}$/); expect(checkCode(JSON.parse(JSON.stringify({ months: [], ...Object.fromEntries(Object.entries(r).reverse()), business: { gst: 'Registered', abn: null, name: 'Sip' } })))).toBe(c)
    const m = structuredClone(r); m.months[1].sales = 1001; expect(checkCode(m)).not.toBe(c); const g = structuredClone(r); g.gaps.pop(); expect(checkCode(g)).not.toBe(c)
  })
  it('never says anyone verified or audited it', () => { for (const f of ['src/components/money/TradingRecordBody.tsx', 'src/app/record/[shop]/[token]/page.tsx', 'src/app/print/trading-record/page.tsx', 'src/lib/money/trading-record.ts']) expect(readFileSync(f, 'utf8').replace('No accountant or auditor has checked them', '')).not.toMatch(/verified|audited|certified|guarantee/i) })
})
describe('the link', () => {
  it('opens the figures as they were, until its end date or until it is stopped', async () => {
    const m = await makeRecord(B, 24, 30, NOW); h.pack = null; expect(await openRecord(B, m.token, NOW)).toMatchObject({ code: m.code, record: { totals: { sales: 1000 } } })
    expect(await openRecord(B, m.token, new Date('2027-02-01T00:00:01Z'))).toBeNull(); expect(await stopRecord(B, m.id, NOW)).toBe(true); expect(await openRecord(B, m.token, NOW)).toBeNull()
  })
  it('not with another shop’s address, a wrong secret or a changed record; the secret is not stored', async () => {
    const m = await makeRecord(B, 12, 7, NOW); expect(await openRecord(C, m.token, NOW)).toBeNull(); expect(await openRecord(B, 'x'.repeat(43), NOW)).toBeNull(); expect(await openRecord('x', m.token, NOW)).toBeNull(); expect(JSON.stringify(h.db.tables)).not.toContain(m.token)
    ;(h.db.tables.agent_settings[0].config as { records: Array<{ record: { totals: { sales: number } } }> }).records[0].record.totals.sales = 9999; expect(await openRecord(B, m.token, NOW)).toBeNull()
  })
  it('the list has no secret in it', async () => { await makeRecord(B, 12, 7, NOW); expect(Object.keys((await listRecords(B))[0]).sort()).toEqual(['code', 'expires_at', 'from', 'id', 'made_at', 'stopped', 'to']) })
})
describe('who may', () => {
  const req = (method: string, body?: object) => new Request('http://t/?business_id=' + B, { method, ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) })
  it('the owner only, not a manager, even one who sees reports', async () => {
    for (const role of ['manager', 'none']) { h.role = role; for (const r of [await GET(req('GET')), await POST(req('POST', { months: 12, days: 30 })), await DELETE(req('DELETE', { id: 'x' }))]) expect(r.status).toBe(403) } expect(h.asked).toEqual([]); expect(h.db.tables.agent_settings).toEqual([])
    h.role = 'owner'; expect((await GET(req('GET'))).status).toBe(200); const p = await (await POST(req('POST', { months: 12, days: 30 }))).json() as { url: string; id: string }; expect(p.url).toMatch(new RegExp(`/record/${B}/[\\w-]{43}$`)); expect((await DELETE(req('DELETE', { id: p.id }))).status).toBe(200); expect((await DELETE(req('DELETE', { id: 'nope' }))).status).toBe(404)
  })
  it('not for longer than 90 days', async () => expect((await POST(req('POST', { months: 12, days: 3650 }))).status).toBe(400))
})
