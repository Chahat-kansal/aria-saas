import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * SPEED-1 — HOW MANY TIMES DOES A REQUEST WAIT FOR THE DATABASE?
 *
 * The production logs of 22 Dec 2026 showed the queries themselves take a few ms while each round trip
 * takes hundreds, so the thing worth pinning is the number of WAITS, not the number of queries. The
 * fake below answers everything in flight at once, and counts that as one round.
 *
 * MUTATION: put an `await` back in front of any read these tests cover → the round count rises → red.
 */
let rounds = 0
let flushing = false
const waiting: Array<() => void> = []
const asked: string[] = []
const rows: Record<string, Array<Record<string, unknown>>> = {}

function schedule() {
  if (flushing) return
  flushing = true
  setTimeout(() => {
    flushing = false
    rounds++
    waiting.splice(0).forEach(f => f())
  }, 0)
}

function table(name: string) {
  const filters: Array<[string, unknown]> = []
  let single = false
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'order', 'limit', 'gte', 'lt', 'lte', 'not', 'is', 'in', 'like', 'neq', 'range']) q[m] = () => q
  q.eq = (c: string, v: unknown) => { filters.push([c, v]); return q }
  q.or = (expr: string) => { if (name === 'pos_users') filters.push(['__or', [...expr.matchAll(/\.eq\.([^,]+)/g)].map(m => m[1])]); return q }
  q.maybeSingle = () => { single = true; return q }
  q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => new Promise(r => {
    asked.push(name)
    waiting.push(() => {
      const hits = (rows[name] ?? []).filter(row => filters.every(([c, v]) =>
        c === '__or' ? (v as string[]).some(id => row.user_id === id || row.auth_user_id === id) : row[c] === v))
      r({ data: single ? (hits[0] ?? null) : hits, error: null, count: hits.length })
    })
    schedule()
  }).then(res, rej)
  return q
}
const db = { from: (n: string) => table(n) }
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (n: string) => table(n) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from: (n: string) => table(n), auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }))
vi.mock('@/lib/aria/business-lifecycle', () => ({ getBusinessLifecycle: async () => null }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async (id: string) => { if (asked.includes('tz:' + id)) return 'Australia/Melbourne'; await new Promise<void>(r => { asked.push('tz:' + id); waiting.push(r); schedule() }); return 'Australia/Melbourne' } }))

beforeEach(() => {
  rounds = 0; asked.length = 0
  for (const k of Object.keys(rows)) delete rows[k]
})

const { resolveOwnerBusinessId } = await import('@/lib/community/resolveOwnerBusinessId')
const { getBid } = await import('@/lib/auth/get-bid')

describe('SPEED-1 — which business is this? one round for the ordinary owner', () => {
  const resolvers: Array<[string, (u: string) => Promise<string | null>]> = [
    ['resolveOwnerBusinessId', u => resolveOwnerBusinessId(db as never, u)],
    ['getBid', u => getBid(db as never, u)],
  ]
  for (const [name, resolve] of resolvers) {
    it(`${name}: active business is the oldest → 1 round`, async () => {
      rows.user_active_business = [{ user_id: 'u', business_id: 'b1' }]
      rows.businesses = [{ id: 'b1', user_id: 'u', is_active: true }]
      expect(await resolve('u')).toBe('b1')
      expect(rounds).toBe(1)
    })
    it(`${name}: a different business of theirs is still honoured (after the ownership check)`, async () => {
      rows.user_active_business = [{ user_id: 'u', business_id: 'b2' }]
      rows.businesses = [{ id: 'b1', user_id: 'u', is_active: true }, { id: 'b2', user_id: 'u', is_active: true }]
      expect(await resolve('u')).toBe('b2')
      expect(rounds).toBe(2)
    })
    it(`${name}: an active row pointing at someone else's business is refused`, async () => {
      rows.user_active_business = [{ user_id: 'u', business_id: 'theirs' }]
      rows.businesses = [{ id: 'theirs', user_id: 'other', is_active: true }, { id: 'b1', user_id: 'u', is_active: true }]
      expect(await resolve('u')).toBe('b1')
    })
    it(`${name}: someone else's business and none of their own → null`, async () => {
      rows.user_active_business = [{ user_id: 'u', business_id: 'theirs' }]
      rows.businesses = [{ id: 'theirs', user_id: 'other', is_active: true }]
      expect(await resolve('u')).toBeNull()
    })
    it(`${name}: no active row → the oldest business, 1 round`, async () => {
      rows.businesses = [{ id: 'b1', user_id: 'u', is_active: true }]
      expect(await resolve('u')).toBe('b1')
      expect(rounds).toBe(1)
    })
  }
})

describe('SPEED-1 — the spend gate', () => {
  it('reads the plan and today’s spend in one round, and still refuses an over-limit business', async () => {
    const { checkSpendAllowed } = await import('@/lib/aria/cost-guard')
    const day = new Date().toISOString().slice(0, 10)
    rows.businesses = [{ id: 'b1', subscription_tier: 'starter' }]
    expect((await checkSpendAllowed('b1', 'chat', 2)).allowed).toBe(true)
    expect(rounds).toBe(1)
    rows.aria_daily_spend = [{ business_id: 'b1', day, total_cost_cents: 10_000_000 }]
    expect((await checkSpendAllowed('b1', 'chat', 2)).allowed).toBe(false)
  })
})

describe('SPEED-1 — the Ask context panel', () => {
  it('waits at most 3 rounds for its reads, and still says what it said', async () => {
    const { buildAxContext } = await import('@/lib/aria/ax-context')
    rows.businesses = [{ id: 'ax1', name: 'Sip', owner_name: 'Sam', timezone: 'Australia/Melbourne' }]
    rows.aria_actions = [{ id: 'a1', business_id: 'ax1', status: 'pending', title: 'Order milk', recommendation: 'Two crates', priority: 'high' }]
    rows.pos_outlet_inventory = [{ business_id: 'ax1', product_id: 'p1', items_on_hand: 1, items_reorder_level: 5 }]
    rows.pos_products = [{ id: 'p1', name: 'Milk' }]
    rows.aria_business_memory = [{ business_id: 'ax1', is_active: true, topic: 'coffee' }]
    const c = await buildAxContext('ax1')
    expect(asked).toHaveLength(12) // 9, plus the three reads of the one approvals list (GAPS-1 K11), sent together
    expect(rounds, `rounds for ${asked.join(', ')}`).toBeLessThanOrEqual(3)
    expect(c).toMatchObject({ ownerName: 'Sam', businessName: 'Sip', awaitingTotal: 1, tags: ['coffee'] })
    expect(c.today.map(t => [t.label, t.value])).toEqual([['Revenue today', 0], ['Sales today', 0]])
    // Ranking order: the decision (95), then low stock (80), then the zero till (70).
    expect(c.noticed.map(n => n.id)).toEqual(['a1', 'low-stock', 'no-sales-today'])
  })
})

describe('SPEED-1 — the routes every page open calls (sign-in check excluded: it is mocked)', () => {
  const open = async (mod: { GET: (r: Request, c?: unknown) => Promise<Response> | Response }, path: string) => {
    rows.user_active_business = [{ user_id: 'u', business_id: 'b1' }]
    rows.businesses = [{ id: 'b1', user_id: 'u', is_active: true, name: 'Sip', slug: 'sip', created_at: '2026-01-01T00:00:00Z' }]
    const res = await mod.GET(new Request('https://x.test' + path), {})
    expect(res.status).toBe(200)
    return res.json() as Promise<Record<string, unknown>>
  }
  it('features/disabled: 1 round, same answer', async () => {
    rows.feature_flags = [{ flag_key: 'nav_a', disabled_for_business_ids: ['b1'] }, { flag_key: 'nav_b', disabled_for_business_ids: ['other'] }]
    expect(await open(await import('@/app/api/features/disabled/route'), '/api/features/disabled')).toEqual({ disabled: ['nav_a'] })
    expect(rounds).toBe(1)
  })
  it('dashboard/inbox: 2 rounds (which business, then list + count together)', async () => {
    rows.customer_interactions_v = [{ id: 'i1', business_id: 'b1', has_unread: true }, { id: 'i2', business_id: 'other', has_unread: true }]
    const d = await open(await import('@/app/api/dashboard/inbox/route'), '/api/dashboard/inbox?filter=unread')
    expect(d.unread_count).toBe(1)
    expect((d.items as Array<{ id: string }>).map(i => i.id)).toEqual(['i1'])
    expect(rounds).toBe(2)
  })
  it('aria/opener: 2 rounds outside the evening takings read', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-22T22:00:00Z'), toFake: ['Date'] }) // 9 am in Melbourne
    try { await open(await import('@/app/api/aria/opener/route'), '/api/aria/opener') } finally { vi.useRealTimers() }
    expect(rounds).toBe(2)
  })
  it('onboarding-tour: 2 rounds for a finished tour', async () => {
    const { TOUR_STEPS } = await import('@/lib/tour-steps')
    const keys = TOUR_STEPS.map(t => t.key)
    rows.onboarding_tour_progress = [{ business_id: 'b1', step: keys[keys.length - 1], completed_steps: keys, dismissed: false, completed_at: '2026-02-01T00:00:00Z' }]
    const d = await open(await import('@/app/api/onboarding-tour/route'), '/api/onboarding-tour')
    expect(d.completed_steps).toEqual(keys)
    expect(rounds).toBe(2)
  })
})

/** Wiring only — these are React components; what is pinned is that no copy went back to its own request. */
describe('SPEED-1 — the browser asks once', () => {
  const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')
  it('every sidebar load goes through shareRequest (the sidebar is mounted twice)', () => {
    const lines = src('components/dashboard/Sidebar.tsx').split('\n').filter(l => /fetch\(.\/api\/(aria\/badge-counts|aria\/business-health-quick|dashboard\/inbox|features\/disabled)/.test(l))
    expect(lines).toHaveLength(4)
    for (const l of lines) expect(l).toContain('shareRequest(')
  })
  it('both staff clock widgets share the day’s sheets, and each clock write forgets a running read first', () => {
    const s = src('app/dashboard/staff/page.tsx')
    expect(s.match(/[^=] todaySheets\(/g)?.length).toBe(2)
    expect(s.match(/forgetRunning\(TODAY_SHEETS\); load\(\)/g)?.length).toBe(2)
  })
  it('the dashboard shell reads the user once while loading', () => {
    const s = src('components/providers/BusinessProvider.tsx')
    const load = s.slice(s.indexOf('const loadBusinesses'), s.indexOf('const switchBusiness'))
    expect(load.match(/auth\.getUser\(/g)?.length).toBe(1)
  })
})
