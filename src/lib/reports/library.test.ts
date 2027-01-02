/** M265, M268, M269 — one list of every report, and two that join areas. MUTATION CHECKS: docs/aria/RUN-MS-STOCKBOOK.md. */
import { readdirSync, existsSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
import { isPage } from '@/lib/ui/page-links.test'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, user: 'owner' as string | null, run: [] as unknown[][] }))
const client = { from: (t: string) => h.db.client.from(t), auth: { getUser: async () => ({ data: { user: h.user ? { id: h.user } : null } }) } }
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/inventory/tile-manifest', () => ({ getVisibleTiles: async () => ({ capabilities: { multiOutlet: true, perishable: true } }) }))
vi.mock('@/lib/inventory/report-pdf', () => ({ renderReportHtml: () => '<html>', generateReportPdf: async () => Buffer.from('%PDF') }))
vi.mock('@/lib/inventory/reports', async o => ({ ...(await o<object>()), generateReport: async (...a: unknown[]) => { h.run.push(a); return { title: 'T', period_label: 'L', sections: [{ title: 'S', columns: ['A', 'B'], rows: [['=HYPERLINK("x")', '$1,200.00']] }], note: null } } }))
import { GET as list } from '@/app/api/reports/library/route'
import { GET as run } from '@/app/api/reports/library/run/route'
import { findReports, libraryFor, notFollowed, openAt, sectionsCsv } from './library'
import { salesPerHour, staffedHours, wasteVsSales } from './cross'
import { REPORT_LIBRARY } from '@/lib/inventory/report-types'
import { rangeOf } from '@/components/reports/use-shared-range'

const B = 'b1', all = libraryFor({ owner: true })
const get = (q: string) => run(new Request('https://x.test/?' + q) as never, undefined as never) as Promise<Response>
beforeEach(() => {
  h.user = 'owner'; h.run = []
  h.db = memoryDb({
    businesses: [{ id: B, user_id: 'owner', is_active: true }], user_active_business: ['owner', 'boss', 'till', 'plain'].map(u => ({ user_id: u, business_id: B })),
    pos_users: [{ business_id: B, auth_user_id: 'boss', role: 'manager', is_active: true, permissions: { can_view_reports: true } }, { business_id: B, auth_user_id: 'plain', role: 'manager', is_active: true, permissions: {} }, { business_id: B, auth_user_id: 'till', role: 'cashier', is_active: true, permissions: { can_view_reports: true } }],
    pos_outlets: [{ id: '11111111-1111-4111-8111-111111111111', business_id: B, name: 'Main', is_active: true }, { id: '22222222-2222-4222-8222-222222222222', business_id: 'other', name: 'Not ours', is_active: true }],
    pos_products: [{ id: 'p', business_id: B, category: ' Gin ', deleted_at: null }],
    aria_task_outputs: [{ id: 'o1', business_id: B, title: 'June look', output_kind: 'dashboard', status: 'ready', created_at: '2026-12-30' }, { id: 'o2', business_id: B, title: 'Half done', output_kind: 'document', status: 'failed', created_at: '2026-12-31' }, { id: 'o3', business_id: 'other', title: 'Not ours', output_kind: 'document', status: 'ready', created_at: '2026-12-31' }],
    canopy_saved_reports: [{ id: 's1', business_id: B, title: 'June look', source_id: 'o1', pdf_url: 'https://x/1.pdf', generated_at: '2026-12-30', source_kind: 'ask_aria_deliverable' }, { id: 's2', business_id: B, title: 'Week 50', source_id: 'w', pdf_url: 'https://x/2.pdf', generated_at: '2026-12-29', source_kind: 'weekly_report' }],
    scheduled_pdf_reports: [{ id: 'sch', business_id: B, label: 'Sales per hour', page_path: '/inventory/reports?type=sales_per_hour&period=weekly', frequency: 'weekly', day_of_week: 1, send_hour_aest: 8, recipients: [{ email: 'a@b.co' }], is_active: true }],
  })
})

describe('the list', () => {
  it('has every report page there is, and every one of them opens', () => {
    const pages = readdirSync('src/app/pos/reports').filter(d => existsSync(`src/app/pos/reports/${d}/page.tsx`)).map(d => '/pos/reports/' + d)
    expect(pages.filter(p => !all.some(e => e.href === p))).toEqual([])
    for (const p of ['/dashboard/staff/reports', '/dashboard/weekly-reports', '/dashboard/shift-reports', '/dashboard/settings/reports']) expect(all.some(e => e.href === p)).toBe(true)
    expect(REPORT_LIBRARY.filter(r => !all.some(e => e.run === r.type))).toEqual([])
    expect(all.filter(e => e.href && !isPage(e.href)).map(e => e.href)).toEqual([]); expect(new Set(all.map(e => e.id)).size).toBe(all.length)
  })
  it('is found by plain words, and by kind', () => {
    expect(findReports(all, 'gst', null).map(e => e.id)).toEqual(['bas']); expect(findReports(all, 'hours takings', null).map(e => e.id)).toContain('sales_per_hour')
    expect(findReports(all, '', 'Till').every(e => e.area === 'Till')).toBe(true); expect(findReports(all, 'zzz', null)).toEqual([])
  })
  it('carries the dates to pages that follow them, and says when a shop is not followed', () => {
    const f = { from: '2026-12-01', to: '2026-12-31' }, of = (id: string) => all.find(e => e.id === id)!
    expect(openAt(of('sales'), f)).toBe('/pos/reports/sales?from=2026-12-01&to=2026-12-31'); expect(openAt(of('bas'), f)).toBe('/pos/reports/bas')
    expect(rangeOf('?from=2026-12-01&to=2026-12-31')!.from.getDate()).toBe(1); for (const bad of ['', '?from=2026-12-31&to=2026-12-01', '?from=x&to=y']) expect(rangeOf(bad)).toBeNull()
    expect(notFollowed(of('sales'), { shop: true })).toBe('All shops together'); expect(notFollowed(of('stock_value'), { shop: true })).toBeNull()
  })
  it('a spreadsheet cell cannot run anything, and money stays money', () => {
    expect(sectionsCsv('T', 'L', [{ title: 'S', columns: ['A'], rows: [['=1+1'], ['-$5.00'], ['a,b']] }], null).split('\n').slice(4)).toEqual(["'=1+1", '-$5.00', '"a,b"'])
  })
})

describe('who sees what', () => {
  it('the owner: everything, with what Ask Aria finished, once each, newest first', async () => {
    const d = await (await list(undefined as never, undefined as never) as Response).json()
    const made = d.entries.filter((e: { area: string }) => e.area === 'Made by Aria')
    expect(made.map((e: { id: string }) => e.id)).toEqual(['made-o1', 'saved-s2']); expect(made[0]).toMatchObject({ href: '/dashboard/ask-aria?made=o1' })
    expect(d.categories).toEqual(['Gin']); expect(d.shops.map((s: { name: string }) => s.name)).toEqual(['Main']); expect(d.schedules).toMatchObject([{ type: 'sales_per_hour', to: ['a@b.co'] }]); expect(d.missing).toEqual([])
  })
  it('a manager the owner lets see reports: no pay, tax, or the owner’s own', async () => {
    h.user = 'boss'; const d = await (await list(undefined as never, undefined as never) as Response).json(), ids = d.entries.map((e: { id: string }) => e.id)
    expect(ids).toContain('sales_per_hour'); expect(ids).toContain('sales'); for (const no of ['bas', 'staff', 'commission', 'weekly', 'made-o1']) expect(ids).not.toContain(no); expect(d.schedules).toEqual([])
    expect((await get('type=waste_vs_sales&from=2026-12-01&to=2026-12-31')).status).toBe(200)
  })
  it('a cashier, a manager without reports, or nobody: nothing', async () => {
    for (const [who, s] of [['till', 403], ['plain', 403], [null, 401]] as const) { h.user = who; expect([(await list(undefined as never, undefined as never) as Response).status, (await get('type=stock_value&from=2026-12-01&to=2026-12-31')).status]).toEqual([s, s]) }
    expect(h.run).toEqual([])
  })
  it('a list that could not be read is named; the rest is there', async () => {
    h.db.failNext['aria_task_outputs.select'] = 'down'; vi.spyOn(console, 'error').mockImplementation(() => {})
    const d = await (await list(undefined as never, undefined as never) as Response).json(); expect(d.missing).toEqual(['what Ask Aria made']); expect(d.entries.length).toBeGreaterThan(20)
  })
})

describe('opening one', () => {
  it('is for the dates, shop and kind picked; another business’s shop, mixed-up dates and made-up types are refused', async () => {
    await get('type=waste_vs_sales&from=2026-12-01&to=2026-12-31&category=Gin'); expect(h.run[0].slice(1)).toEqual([B, 'waste_vs_sales', 'daily', null, undefined, { from: '2026-12-01', to: '2026-12-31', category: 'Gin' }])
    await get('type=sales_per_hour&from=2026-12-01&to=2026-12-31&outlet_id=11111111-1111-4111-8111-111111111111'); expect(h.run[1][4]).toBe('11111111-1111-4111-8111-111111111111')
    for (const [q, s] of [['type=sales_per_hour&from=2026-12-01&to=2026-12-31&outlet_id=22222222-2222-4222-8222-222222222222', 404], ['type=stock_value&from=2026-12-31&to=2026-12-01', 400], ['type=secrets&from=2026-12-01&to=2026-12-31', 404], ['type=stock_value&from=soon&to=2026-12-31', 400]] as const) expect((await get(q)).status).toBe(s)
    expect(h.run).toHaveLength(2)
  })
  it('as a spreadsheet', async () => { const r = await get('type=stock_value&from=2026-12-01&to=2026-12-31&format=csv'); expect(r.headers.get('content-disposition')).toContain('stock-value-2026-12-01-to-2026-12-31.csv'); expect(await r.text()).toContain(`"'=HYPERLINK(""x"")","$1,200.00"`) })
})

describe('sales for each staffed hour', () => {
  const tz = 'Australia/Melbourne', range = { start: '2026-12-01T13:00:00.000Z', end: '2026-12-02T12:59:59.999Z' } // 2 Dec in Melbourne
  it('hours are cut into the shop’s own hours, less the break, and only inside the dates', () => {
    const s = staffedHours([{ in: '2026-12-01T22:00:00Z', out: '2026-12-02T02:00:00Z', break_minutes: 60 }, { in: '2026-12-01T12:00:00Z', out: '2026-12-01T14:00:00Z', break_minutes: 0 }], tz, range)
    expect(s.total).toBeCloseTo(4); expect([...s.byDay.keys()]).toEqual(['2026-12-02']); expect(s.byHour.get(9)).toBeCloseTo(0.75); expect(s.byHour.get(0)).toBeCloseTo(1)
  })
  it('joins takings to hours; an hour with nobody on is a dash, not a number', () => {
    const r = salesPerHour([{ at: '2026-12-01T22:30:00Z', amount: 90 }, { at: '2026-12-02T05:30:00Z', amount: 10 }], [{ in: '2026-12-01T22:00:00Z', out: '2026-12-02T00:00:00Z', break_minutes: 0 }], 1, tz, range)
    expect(r.sections[0].rows).toEqual([['Wed, 2 Dec', '$100.00', 2, '$50.00']]); expect(r.sections[1].rows).toEqual([['9 am', '$90.00', 1, '$90.00'], ['10 am', '$0.00', 1, '$0.00'], ['4 pm', '$10.00', 'None clocked', '—']])
    expect(r.note).toContain('1 shift has no clock-out'); expect(salesPerHour([{ at: '2026-12-01T22:30:00Z', amount: 90 }], [], 0, tz, range).note).toContain('no figure per hour')
  })
})

describe('waste against sales', () => {
  const i = (name: string, o = {}) => ({ name, category: 'Cakes', sold: 0, took: 0, wasted: 0, cost_cents: 0, uncosted: 0, ...o })
  it('puts each item’s waste beside what it sold; an unknown cost is said, never $0', () => {
    const r = wasteVsSales([i('Scone', { sold: 9, took: 45, wasted: 1, cost_cents: 120 }), i('Tart', { wasted: 2, uncosted: 1 }), i('Pie', { sold: 4, took: 20, wasted: 4, cost_cents: 300, uncosted: 1, category: 'Savoury' }), i('Unsold')], null)
    expect(r.sections[0].rows).toEqual([['Pie', 4, '$20.00', 4, '50.0%', '$3.00 or more'], ['Scone', 9, '$45.00', 1, '10.0%', '$1.20'], ['Tart', 0, '$0.00', 2, '100.0%', 'Not known']])
    expect(r.sections[0].total_row).toEqual(['Total', 13, '$65.00', 7, '35.0%', '$4.20 or more']); expect(r.note).toContain('2 waste entries have no cost')
    expect(wasteVsSales([i('Scone', { sold: 9 }), i('Pie', { sold: 4, category: 'Savoury' })], 'Savoury').sections[0].rows).toHaveLength(1)
  })
})
