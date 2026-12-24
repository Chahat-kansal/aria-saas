import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'

// Production runs on Vercel in UTC. This box runs in Australia/Melbourne, which would hide every
// server-clock bug this file exists to catch, so the process clock is pinned to UTC here.
const ORIGINAL_TZ = process.env.TZ
process.env.TZ = 'UTC'
afterAll(() => { process.env.TZ = ORIGINAL_TZ })

/**
 * FIX-SWEEP-A PHASE 7 — /api/compliance/bas reads the VENUE's clock, not the server's.
 *
 * 31 Dec 2026 14:30 UTC is already 1 Jan 2027 01:30 in Melbourne (AEDT). The server clock says
 * Q2 FY2027 with Q1 as "prior"; the venue is in Q3 FY2027 with Q2 as prior.
 */

const reads: Array<{ table: string; filters: Array<[string, unknown]> }> = []
function chain(table: string) {
  const entry = { table, filters: [] as Array<[string, unknown]> }
  reads.push(entry)
  const self: Record<string, unknown> = {}
  for (const m of ['select', 'gte', 'lte', 'order', 'range']) self[m] = () => self
  self.eq = (c: string, v: unknown) => { entry.filters.push([c, v]); return self }
  self.maybeSingle = async () => table === 'businesses'
    ? { data: { id: 'b1', name: 'Sip', gst_registered_from: null, timezone: 'Australia/Melbourne' }, error: null }
    : { data: null, error: null }
  self.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res)
  return self
}
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) }, from: chain }),
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: chain } }))
vi.mock('@/lib/aria/upsert-aria-action', () => ({ upsertAriaAction: async () => null }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, h: unknown) => h }))

beforeEach(() => { reads.length = 0; vi.useFakeTimers({ now: new Date('2026-12-31T14:30:00Z'), toFake: ['Date'] }) })
afterEach(() => { vi.useRealTimers() })

const get = async () => {
  const { GET } = await import('./route')
  const res = await (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://x/api/compliance/bas?business_id=b1'))
  return res.json() as Promise<Record<string, unknown> & { tax_calendar: Array<{ label: string; date: string; days_until: number }> }>
}

describe('GET /api/compliance/bas — venue clock', () => {
  it('the current quarter is the venue’s (Q3 FY2027 on 1 Jan in Melbourne), not the server’s', async () => {
    const j = await get()
    expect(j.quarter).toBe('Q3 FY2027')
    expect(j.period_start).toBe('2027-01-01')
    expect(j.due_date).toBe('2027-04-28')
    // 1 Jan → 28 Apr 2027, venue calendar days
    expect(j.days_until_due).toBe(117)
  })

  it('the prior-quarter comparison reads Q2 (Oct–Dec), the quarter before the venue’s', async () => {
    await get()
    const priorRead = reads.filter(r => r.table === 'bas_drafts').map(r => r.filters.find(f => f[0] === 'period_start')?.[1])
    // current-quarter draft, then the prior-quarter draft — in that order
    expect(priorRead).toEqual(['2027-01-01', '2026-10-01'])
  })

  it('tax calendar counts days from the venue’s today', async () => {
    const j = await get()
    const super28 = j.tax_calendar.find(t => t.date === '2027-01-28')
    expect(super28?.days_until).toBe(27)
  })
})
