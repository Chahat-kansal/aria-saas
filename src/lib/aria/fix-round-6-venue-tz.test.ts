import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * FIX-ROUND-6 P2 — day boundaries are the VENUE's, not Melbourne's, not the server's, not the device's.
 *
 *  - getRevenueSnapshot / getRevenueForRange: boundary zone = businesses.timezone (resolveBusinessTimezone),
 *    Melbourne only as fallback.
 *  - facts-packet: today / this week / MTD windows in the venue zone (last_month was server-local = UTC).
 *  - menu pages: open-now / daypart in the venue wall clock (was hard-coded Australia/Sydney).
 *  - payroll / leave / bookings / report date picker: calendar dates read from local fields, "today"
 *    from the venue clock (was `.toISOString().slice(0,10)` of local midnight = the previous AU day).
 *
 * Every behavioural case runs twice, with the PROCESS clock pinned to UTC (production) and to
 * Australia/Perth (a device/server in another AU zone) — the answer must not move.
 */

const h = vi.hoisted(() => ({
  tzById: {} as Record<string, string | null>,
  salesCalls: [] as Array<Array<[string, string, unknown]>>,
}))

function chain(table: string) {
  const filters: Array<[string, string, unknown]> = []
  const self: Record<string, unknown> = {}
  let id = ''
  self.select = () => self
  for (const m of ['eq', 'neq', 'gte', 'lte', 'lt', 'gt', 'in', 'is', 'not', 'order', 'limit', 'range']) {
    self[m] = (c: string, v: unknown) => { filters.push([m, c, v]); if (m === 'eq' && c === 'id') id = String(v); return self }
  }
  self.maybeSingle = async () => {
    if (table === 'businesses') return { data: { timezone: h.tzById[id] ?? null, weekly_revenue_target: null }, error: null }
    return { data: null, error: null }
  }
  self.then = (f: (v: unknown) => unknown, rj?: (e: unknown) => unknown) => {
    if (table === 'pos_sales') h.salesCalls.push(filters)
    return Promise.resolve({ data: [{ total_amount: 10 }], error: null }).then(f, rj)
  }
  return self
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: chain } }))

const ORIGINAL_TZ = process.env.TZ
afterAll(() => { process.env.TZ = ORIGINAL_TZ })
afterEach(() => { vi.useRealTimers() })

const root = join(__dirname, '..', '..', '..')
const src = (p: string) => readFileSync(join(root, p), 'utf8')

describe.each(['UTC', 'Australia/Perth'])('process clock pinned to %s', (processTz) => {
  beforeAll(() => { process.env.TZ = processTz })
  let n = 0
  const bid = (tz: string | null) => { const id = `${processTz}-${tz}-${n++}`; h.tzById[id] = tz; return id }

  it('getRevenueSnapshot: a Perth venue’s day is Perth midnight to Perth midnight', async () => {
    const { getRevenueSnapshot } = await import('./revenue-snapshot')
    const s = await getRevenueSnapshot(bid('Australia/Perth'), '2026-12-20')
    expect(s.window_start).toBe('2026-12-19T16:00:00.000Z')   // 00:00 AWST (+8)
    expect(s.window_end).toBe('2026-12-20T15:59:59.000Z')
    expect(s.provenance).toBeTruthy()
  })

  it('getRevenueSnapshot: Melbourne venue → AEDT midnight; no/invalid zone → Melbourne fallback', async () => {
    const { getRevenueSnapshot } = await import('./revenue-snapshot')
    expect((await getRevenueSnapshot(bid('Australia/Melbourne'), '2026-12-20')).window_start).toBe('2026-12-19T13:00:00.000Z')
    expect((await getRevenueSnapshot(bid(null), '2026-12-20')).window_start).toBe('2026-12-19T13:00:00.000Z')
    expect((await getRevenueSnapshot(bid('Not/AZone'), '2026-12-20')).window_start).toBe('2026-12-19T13:00:00.000Z')
  })

  it('getRevenueForRange: venue zone for both ends; an explicit tz wins; the query bounds are those instants', async () => {
    const { getRevenueForRange } = await import('./revenue-snapshot')
    h.salesCalls.length = 0
    const r = await getRevenueForRange(bid('Australia/Adelaide'), '2026-12-14', '2026-12-20')
    expect(r.window_start).toBe('2026-12-13T13:30:00.000Z')   // 00:00 ACDT (+10:30)
    expect(r.window_end).toBe('2026-12-20T13:29:59.000Z')
    expect(h.salesCalls[0]).toContainEqual(['gte', 'created_at', '2026-12-13T13:30:00.000Z'])
    expect(h.salesCalls[0]).toContainEqual(['eq', 'status', 'completed'])
    const forced = await getRevenueForRange(bid('Australia/Adelaide'), '2026-12-14', '2026-12-20', 'Australia/Brisbane')
    expect(forced.window_start).toBe('2026-12-13T14:00:00.000Z') // explicit AEST (+10, no DST)
  })

  it('facts-packet: "today" and "this week" start at the venue’s midnight / Monday', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T02:00:00Z'))           // Sun 20 Dec: 10 am Perth, 1 pm Melbourne
    const { windowPairForPeriod } = await import('./ask/facts-packet')
    expect(windowPairForPeriod('today', 'Australia/Perth')!.current.start).toBe('2026-12-19T16:00:00.000Z')
    expect(windowPairForPeriod('today', 'Australia/Melbourne')!.current.start).toBe('2026-12-19T13:00:00.000Z')
    expect(windowPairForPeriod('today', 'Australia/Perth')!.current.label).toContain('AWST')
    // Monday 14 Dec 00:00 AWST
    expect(windowPairForPeriod('same_week_last_month', 'Australia/Perth')!.current.start).toBe('2026-12-13T16:00:00.000Z')
  })

  it('facts-packet: last_month MTD is venue calendar days (was server-local = UTC on Vercel)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-31T20:00:00Z'))           // already 1 Jan 2027 07:00 in Melbourne
    const { windowPairForPeriod } = await import('./ask/facts-packet')
    const p = windowPairForPeriod('last_month', 'Australia/Melbourne')!
    expect(p.current.start).toBe('2026-12-31T13:00:00.000Z')     // 1 Jan 00:00 AEDT
    expect(p.current.end).toBe('2027-01-01T13:00:00.000Z')       // 2 Jan 00:00 AEDT (exclusive)
    expect(p.comparison!.start).toBe('2026-11-30T13:00:00.000Z') // 1 Dec 00:00 AEDT
    expect(p.current.label).toContain('2027-01-01')
  })

  it('buildFactsPacket reads the venue zone and queries from the venue’s Monday', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T02:00:00Z'))
    const { buildFactsPacket } = await import('./ask/facts-packet')
    h.salesCalls.length = 0
    const f = await buildFactsPacket(bid('Australia/Perth'), null as never)
    expect(h.salesCalls[0]).toContainEqual(['gte', 'created_at', '2026-12-13T16:00:00.000Z'])
    expect(f.current_window).toContain('AWST')
  })

  it('open-now wall clock: the same instant is a different venue hour in Perth and Melbourne', async () => {
    const { toAESTWallClock } = await import('@/lib/date-au')
    const at = '2026-12-20T00:30:00Z'
    expect(toAESTWallClock(at, 'Australia/Perth').getUTCHours()).toBe(8)       // 8:30 am — open
    expect(toAESTWallClock(at, 'Australia/Melbourne').getUTCHours()).toBe(11)
    expect(toAESTWallClock(at, 'Australia/Perth').getUTCDay()).toBe(0)
  })

  it('calendarYmd / localDateOfYmd round-trip the calendar date in any process zone', async () => {
    const { calendarYmd, localDateOfYmd } = await import('@/lib/staff/schedule-week')
    for (const ymd of ['2026-12-01', '2026-12-31', '2027-03-01']) expect(calendarYmd(localDateOfYmd(ymd))).toBe(ymd)
    // The old reading of a local-midnight Date — in Perth it is the previous day:
    const old = localDateOfYmd('2026-12-01').toISOString().slice(0, 10)
    expect(old).toBe(processTz === 'UTC' ? '2026-12-01' : '2026-11-30')
  })

  it('report date picker presets: venue today, Monday-first weeks (Sunday is not next week)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T02:00:00Z'))           // Sunday 20 Dec in AU
    const { presetRange, rangeYmd } = await import('@/components/reports/date-range')
    const today = presetRange('Today', 'Australia/Perth')
    expect([rangeYmd(today.from), rangeYmd(today.to)]).toEqual(['2026-12-20', '2026-12-20'])
    const wk = presetRange('This Week', 'Australia/Perth')
    expect([rangeYmd(wk.from), rangeYmd(wk.to)]).toEqual(['2026-12-14', '2026-12-20'])
    const lw = presetRange('Last Week', 'Australia/Perth')
    expect([rangeYmd(lw.from), rangeYmd(lw.to)]).toEqual(['2026-12-07', '2026-12-13'])
    const lm = presetRange('Last Month', 'Australia/Perth')
    expect([rangeYmd(lm.from), rangeYmd(lm.to)]).toEqual(['2026-11-01', '2026-11-30'])
  })
})

describe('call sites (source) — no hard-coded Sydney / UTC-day reads left on the named screens', () => {
  const menus = ['src/app/menu/[slug]/page.tsx', 'src/app/menu/[slug]/[menu_key]/page.tsx', 'src/app/pos/(fullscreen)/menu/page.tsx']
  it.each(menus)('%s computes open-now in the venue zone', (p) => {
    const t = src(p)
    expect(t).not.toMatch(/Australia\/Sydney/)
    // EXTERNAL-1 — the public menus now ask openingStatus(), which reads the same venue clock (its own test proves it).
    expect(t).toMatch(/toAESTWallClock\(new Date\(\)\.toISOString\(\), (biz\.timezone|tz)|openingStatus\([^\n]*biz\.timezone/)
    expect(t).toMatch(/select\('[^']*timezone'\)/)
  })
  it('payroll / leave / bookings no longer read local-midnight Dates through toISOString', () => {
    expect(src('src/app/dashboard/staff/payroll/page.tsx')).not.toMatch(/setDate\(1\); return d\.toISOString/)
    expect(src('src/app/dashboard/staff/leave/page.tsx')).not.toMatch(/day\.toISOString\(\)\.slice\(0, 10\)/)
    const b = src('src/app/dashboard/bookings/page.tsx')
    expect(b).toMatch(/function dateStr\(d: Date\) \{ return calendarYmd\(d\) \}/)
    expect(b).toMatch(/const today = venueToday\(venueTz\)/)
  })
  it.each(['actions', 'advanced', 'cashier', 'closures', 'commission', 'sales'])('reports/%s reads picked days with rangeYmd', (r) => {
    const t = src(`src/app/pos/reports/${r}/page.tsx`)
    expect(t).not.toMatch(/range\.(from|to)\.toISOString\(\)\.split/)
    expect(t).toMatch(/rangeYmd\(range\.from\)/)
  })
})
