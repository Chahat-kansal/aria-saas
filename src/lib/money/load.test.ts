import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

type Row = Record<string, unknown>
const h = vi.hoisted(() => ({ t: {} as Record<string, Array<Record<string, unknown>>>, fail: '' }))
vi.mock('@/lib/supabase-admin', () => {
  const val = (r: Row, k: string) => k.split('.').reduce<unknown>((o, p) => (o as Row | undefined)?.[p], r)
  const from = (name: string) => {
    let rows = [...(h.t[name] ?? [])].map(r => name === 'pos_sale_items' ? { ...r, pos_sales: h.t.pos_sales.find(s => s.id === r.sale_id) } : r), one = false
    const q: Record<string, unknown> = {}, keep = (f: (r: Row) => boolean) => { rows = rows.filter(f); return q }
    Object.assign(q, {
      select: () => q, order: () => q, or: () => q, not: () => q, limit: (n: number) => { rows = rows.slice(0, n); return q }, range: (a: number, b: number) => { rows = rows.slice(a, b + 1); return q },
      eq: (k: string, v: unknown) => keep(r => val(r, k) === v), in: (k: string, v: unknown[]) => keep(r => v.includes(val(r, k))), gt: (k: string, v: string) => keep(r => String(val(r, k)) > v),
      gte: (k: string, v: string) => keep(r => (/_at|clock/.test(k) ? Date.parse(String(val(r, k))) >= Date.parse(v) : String(val(r, k)) >= v)), lte: (k: string, v: string) => keep(r => (/_at|clock/.test(k) ? Date.parse(String(val(r, k))) <= Date.parse(v) : String(val(r, k)) <= v)),
      maybeSingle: () => { one = true; return q }, then: (ok: (x: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(h.fail === name ? { data: null, error: { message: 'down' } } : { data: one ? rows[0] ?? null : rows, error: null }).then(ok, no),
    })
    return q
  }
  return { supabaseAdmin: { from } }
})
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Perth' }))
vi.mock('@/lib/staff/rostered', () => ({ loadTeamDays: async () => ({ shifts: h.t.roster ?? [], open: [], removed: [], publishedWeeks: new Set() }) }))
vi.mock('@/lib/staff/cover', () => ({ payFor: async (_b: string, _s: string, list: Array<{ id: string }>) => new Map(list.map(s => [s.id, 8000])) }))
vi.mock('@/lib/staff/super-due-load', () => ({ loadSuper: async () => ({ aside: { total_cents: 5000, unknown: [] }, next: null, coming: { building_wages_cents: 10000, unpriced_hours: 0 } }) }))
import { salesToday, tradingWindow } from './trading-day'
import { venueDailySeries } from '@/lib/pos/daily-series'
import { toAESTEnd, toAESTStart } from '@/lib/date-au'
import { loadMoney, loadPhoneMoney } from './load'
import { getRevenueByDay } from '@/lib/aria/revenue-snapshot'

const B = 'biz', now = new Date('2026-12-18T10:00:00Z') // 6 pm Friday in Perth
const sale = (id: string, total: number, at: string, more: Row = {}): Row => ({ id, business_id: B, status: 'completed', total_amount: total, tax_amount: +(total / 11).toFixed(2), created_at: at, outlet_id: 'A', payment_method: 'cash', original_sale_id: null, parent_sale_id: null, ...more })
beforeEach(() => {
  h.fail = ''
  h.t = {
    pos_sales: [sale('a', 110, '2026-12-18T01:00:00Z'), sale('late', 55, '2026-12-17T15:30:00Z') /* 11.30 pm Thursday in Perth, already Friday in Melbourne */, sale('v', 999, '2026-12-18T02:00:00Z', { status: 'voided' }), sale('d', 888, '2026-12-18T02:00:00Z', { status: 'draft' }), sale('other', 777, '2026-12-18T02:00:00Z', { business_id: 'else' }),
      sale('b', 220, '2026-12-18T03:00:00Z', { outlet_id: 'B' }), sale('r', -55, '2026-12-18T04:00:00Z', { status: 'refunded', tax_amount: null, original_sale_id: 'a' })],
    pos_sale_items: [{ id: '1', sale_id: 'a', product_id: 'p', product_name: 'Latte', quantity: 20 }, { id: '2', sale_id: 'b', product_id: 'p', product_name: 'Latte', quantity: 40 }, { id: '3', sale_id: 'late', product_id: 'p', product_name: 'Latte', quantity: 10 }, { id: '4', sale_id: 'r', product_id: 'p', product_name: 'Latte', quantity: -10 }],
    pos_products: [{ id: 'p', business_id: B, name: 'Latte', price: 5.5, cost_price: 1 }], pos_outlet_inventory: [{ id: 'i', business_id: B, product_id: 'p', outlet_id: 'B', item_cost: 1.5, last_item_cost: null }],
    pos_outlets: [{ id: 'A', business_id: B, name: 'City' }, { id: 'B', business_id: B, name: 'Beach' }],
    pos_returns: [{ id: 'ret', business_id: B, return_sale_id: 'r' }], pos_return_lines: [{ id: 'l', return_id: 'ret', product_id: 'p', quantity: 10, restock: false }],
    business_expenses: [{ id: 'e', business_id: B, label: 'Rent', amount: 3100 }], business_hours: [], bank_accounts: [], agent_settings: [], staff_members: [{ id: 'm', business_id: B, status: 'active', superannuation_rate: 12 }],
    pos_timesheets: [{ id: 't', business_id: B, staff_member_id: 'm', staff_name: 'Mia', clock_in: '2026-12-18T00:00:00Z', clock_out: '2026-12-18T04:00:00Z', hours_worked: 4, total_pay_cents: 10000, outlet_id: 'A' }],
    supplier_invoices: [{ id: 'x', business_id: B, supplier_name: 'Milk Co', total: 80, due_date: '2026-12-10', status: 'pending' }, { id: 'y', business_id: B, supplier_name: 'Paid Co', total: 500, due_date: '2026-12-20', status: 'paid' }], payroll_runs: [],
  }
})

describe('the reads behind Made today', () => {
  it('sales match the sales every other screen shows, on the venue’s own day', async () => {
    const m = await loadMoney(B, now), days = await getRevenueByDay(B, '2026-12-17', '2026-12-18', 'Australia/Perth')
    expect(m.day).toBe('2026-12-18'); expect(m.today.takings).toBe(330); expect(days.find(d => d.date === m.day)?.revenue).toBe(m.today.takings); expect(m.yesterday.takings).toBe(55)
  })
  it('adds up: refund GST from its sale, goods not put back stay a cost, each shop’s own cost', async () => {
    const m = (await loadMoney(B, now)).today, get = (k: string) => m.lines.find(l => l.key === k)?.amount
    expect(get('gst')).toBe(-25); expect(get('goods')).toBe(-80) // 20 at $1 and 40 at $1.50
    expect([get('refunds'), get('wages'), get('super'), get('fixed')]).toEqual([-55, -100, -12, -100]); expect(m.made).toBe(-42); expect(m.headline).toBe('Lost $42.00'); expect(m.certain).toBe('exact')
  })
  it('the roster speaks only for a day nobody clocked in', async () => {
    h.t.roster = [{ id: 's', staff_member_id: 'n', staff_name: 'Sam', start_time: '2026-12-18T08:00:00', end_time: '2026-12-18T12:00:00', published: true, outlet_id: 'A' }]
    expect((await loadMoney(B, now)).today.lines.find(l => l.key === 'wages')?.amount).toBe(-100)
    h.t.pos_timesheets = []; expect((await loadMoney(B, now)).today.lines.find(l => l.key === 'wages')?.amount).toBe(-80)
  })
  it('no balance, no cash days and nothing safe to spend; with one, bills and super come off', async () => {
    const none = await loadPhoneMoney(B, now); expect(none.cash_days.days).toBeNull(); expect(none.safe.amount).toBeNull(); expect(none.parts.bills_due).toBe(80); expect(none.bills[0].late).toBe(true)
    h.t.bank_accounts = [{ id: 'k', business_id: B, is_active: true, balance: 1000, account_type: 'transaction', last_synced_at: null }, { id: 'c', business_id: B, is_active: true, balance: 400, account_type: 'credit-card' }]
    // M94 — was 770: the GST on this quarter's sales (10 + 5 + 20, less 5 on the refund) is the tax office's, so it comes off too.
    const m = await loadPhoneMoney(B, now); expect(m.safe.amount).toBe(740); expect(m.parts.gst?.quarters).toEqual([{ label: 'Q2 FY2027', amount: 30, due: '28/02/2027' }])
    let sum = 0; for (const l of m.working.lines) sum += l.amount ?? 0
    expect(sum).toBe(740) // the lines shown are the sum
  })
  it('M94: last quarter’s GST stays set aside until its BAS is marked as sent', async () => {
    h.t.bank_accounts = [{ id: 'k', business_id: B, is_active: true, balance: 1000, account_type: 'transaction', last_synced_at: null }]
    const jan = new Date('2027-01-05T04:00:00Z'), gst = async () => (await loadPhoneMoney(B, jan)).parts.gst!
    expect((await gst()).quarters.map(q => [q.label, q.amount])).toEqual([['Q2 FY2027', 30], ['Q3 FY2027', 0]])
    h.t.bas_drafts = [{ id: 'd', business_id: B, period_start: '2026-10-01', status: 'lodged' }]; expect((await gst()).quarters.map(q => q.label)).toEqual(['Q3 FY2027'])
    h.t.businesses = [{ id: B, gst_registered: false }]; expect((await gst()).not_registered).toBe(true)
  })
  it('M94: a sale with no GST recorded is named, and the figure becomes a ceiling', async () => {
    h.t.pos_sales.push(sale('n', 44, '2026-12-18T05:00:00Z', { tax_amount: null })); h.t.bank_accounts = [{ id: 'k', business_id: B, is_active: true, balance: 1000, account_type: 'transaction', last_synced_at: null }]
    const m = await loadPhoneMoney(B, now); expect(m.safe.at_most).toBe(true); expect(m.safe.says).toContain('1 sale has no GST recorded'); expect(m.working.missing[0]).toBe('GST on 1 sale with none recorded')
  })
  it('the phone’s Sales tile is the shop’s own day: its zone, and its late closing', async () => {
    const t = async (at: string) => { const s = await salesToday(B, new Date(at)); return [s.day, s.revenue] }
    expect(await t('2026-12-17T15:45:00Z')).toEqual(['2026-12-17', 55]) // 11.45 pm Thursday in Perth; Melbourne is already on Friday
    expect((await loadMoney(B, now)).today.takings).toBe((await salesToday(B, now)).revenue)
    h.t.business_hours = [0, 1, 2, 3, 4, 5, 6].map(d => ({ id: 'h' + d, business_id: B, day_of_week: d, open_time: '17:00:00', close_time: '02:00:00', is_closed: false }))
    expect((await loadMoney(B, now)).day_words).toBe('trading day, to 2 am')
    h.t.pos_sales.push(sale('small', 11, '2026-12-17T17:00:00Z')) // 1 am Friday is still Thursday night
    expect(await t('2026-12-17T17:30:00Z')).toEqual(['2026-12-17', 66]); expect((await loadMoney(B, now)).yesterday.takings).toBe(66); expect((await t('2026-12-18T10:00:00Z'))[1]).toBe(330)
  })
  it('Home’s series goes by the same day, and an ordinary shop’s is untouched', () => {
    const rows = [{ created_at: '2026-12-17T17:00:00Z', total_amount: 11 }], fill = { from: '2026-12-17', to: '2026-12-18' }
    expect(venueDailySeries(rows, 'Australia/Perth', fill, 120).map(d => d.revenue)).toEqual([11, 0]); expect(venueDailySeries(rows, 'Australia/Perth', fill).map(d => d.revenue)).toEqual([0, 11])
    expect(tradingWindow('2026-12-17', '2026-12-18', 'Australia/Perth', 0)).toEqual({ start: toAESTStart('2026-12-17', 'Australia/Perth'), end: toAESTEnd('2026-12-18', 'Australia/Perth') })
    expect(tradingWindow('2026-12-17', '2026-12-17', 'Australia/Perth', 120)).toEqual({ start: '2026-12-16T18:00:00.000Z', end: expect.stringMatching(/^2026-12-17T17:59:59/) })
    for (const f of ['reports', 'revenue-comparison']) expect(readFileSync(`src/app/api/pos/${f}/route.ts`, 'utf8')).toContain('dayRunsOver(')
    for (const f of ['bas', 'finance', 'xero']) { expect(readFileSync(`src/app/dashboard/${f}/page.tsx`, 'utf8')).toContain('<CalendarDateNote />') }
    for (const f of ['compliance/bas', 'finance/overview']) expect(readFileSync(`src/app/api/${f}/route.ts`, 'utf8')).not.toMatch(/dayRunsOver|tradingWindow/)
  })
  it('a read that fails is an error, not $0', async () => { h.fail = 'pos_timesheets'; await expect(loadMoney(B, now)).rejects.toThrow('pos_timesheets') })
  it('the chat, the cards and the phone use this one sum', () => {
    expect(readFileSync('src/lib/aria-tools.ts', 'utf8')).toMatch(/case 'get_money_made'[\s\S]{0,120}@\/lib\/money\/load/)
    for (const f of ['components/dashboard/RetailDashboard.tsx', 'app/dashboard/cash-flow/page.tsx']) expect(readFileSync('src/' + f, 'utf8')).toContain('<MadeTodayCard')
    expect(readFileSync('src/app/api/money/today/route.ts', 'utf8')).toContain("from '@/lib/money/load'")
  })
})

describe('M110 the lender pack', () => {
  const jan = new Date('2027-01-05T04:00:00Z')
  it('whole months only, this month left out', async () => {
    const { wholeMonths } = await import('./lender-pack'); expect(wholeMonths('2027-01-05', 2)).toEqual([{ month: '2026-11', label: 'November 2026', from: '2026-11-01', to: '2026-11-30' }, { month: '2026-12', label: 'December 2026', from: '2026-12-01', to: '2026-12-31' }])
  })
  it('adds up from the records, and names what is not there', async () => {
    const { loadLenderPack } = await import('./lender-pack')
    h.t.supplier_invoices = [{ id: 'x', business_id: B, supplier_name: 'Milk Co', total: 110, gst_amount: 10, invoice_date: '2026-12-05', due_date: '2026-12-20', status: 'pending' }, { id: 'w', business_id: B, supplier_name: 'Void Co', total: 900, gst_amount: 1, invoice_date: '2026-12-05', status: 'void' }, { id: 'z', business_id: B, supplier_name: 'Egg Co', total: 30, gst_amount: null, invoice_date: '2026-12-06', due_date: null, status: 'pending' }]
    h.t.business_expenses = [{ id: 'e', business_id: B, label: 'Rent', amount: 3100 }, { id: 'f', business_id: B, label: 'Milk Co', amount: 110, expense_date: '2026-12-05', supplier_invoice_id: 'x' }, { id: 'g', business_id: B, label: 'Plumber', amount: 300, expense_date: '2026-12-02' }]
    const p = await loadLenderPack(B, 3, jan), dec = p.months[2]
    expect(p.months.map(m => m.label)).toEqual(['October 2026', 'November 2026', 'December 2026'])
    expect(dec).toMatchObject({ sales: 385, refunds: 55, gst: 30, net: 300, transactions: 3, bills: 140, expenses: 300, wages: null })
    expect(p.quarters).toEqual([{ label: 'Q2 FY2027', gst_on_sales: 30, gst_unknown: 0, gst_on_bills: 10, bills_no_gst: 1, bas: 'Not marked as lodged in Aria', whole: true }])
    expect(p.bills).toMatchObject({ total: 140, late: 110, no_date: 1 }); expect(p.cash).toBeNull()
    const gaps = p.gaps.join(' '); for (const g of ['October 2026, November 2026', 'No approved pay runs', 'bank balance is not known', '1 supplier bill has no GST', 'No ABN']) expect(gaps).toContain(g)
  })
  it('a failed read makes no pack at all', async () => { const { loadLenderPack } = await import('./lender-pack'); h.fail = 'payroll_runs'; await expect(loadLenderPack(B, 3, jan)).rejects.toThrow('payroll_runs read failed') })
  it('only the owner may make it', () => { expect(readFileSync('src/app/api/money/lender-pack/route.ts', 'utf8')).toContain('requireOwner(await resolveMembership') })
})
