import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'

// LIVE-REPAIR-3 — cron/publish-scheduled, the ONE publisher (founder decision: approved + due = post).
//
// 1. It counted every settled fetch as published, so a 404/500 from the publish route was reported
//    as success. Only an ok response counts now.
//    MUTATION CHECK: restore `results.filter(r => r.status === 'fulfilled').length` → test 1 red.
// 2. SAFETY: live data holds approved/scheduled posts due in May 2026. A post more than 24h overdue
//    (STALE_AFTER_MS) is never published: not fetched, row not written, logged and counted 'stale'.
//    MUTATION CHECK: drop `.gte('scheduled_for', staleCutoff)` from the due-post query → test 2 red
//    (the May post is published).

const NOW = new Date('2026-12-18T23:00:00Z').getTime()
const DAY = 24 * 60 * 60 * 1000
const ROWS = [
  { id: 'fresh-1', scheduled_for: new Date(NOW - 60_000).toISOString() },
  { id: 'fresh-2', scheduled_for: new Date(NOW - 2 * 3600_000).toISOString() },
  { id: 'fresh-3', scheduled_for: new Date(NOW - 23 * 3600_000).toISOString() },
  { id: 'may-post', scheduled_for: '2026-05-21T09:00:00Z' },
  { id: 'just-stale', scheduled_for: new Date(NOW - DAY - 60_000).toISOString() },
]
const writes: string[] = []

let switched = true
vi.mock('@/lib/agents/switch', () => ({ agentOn: async () => switched }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => {
      const preds: Array<(r: { scheduled_for: string }) => boolean> = []
      const chain: Record<string, unknown> = {}
      chain.select = () => chain
      let status: string | null = null
      chain.eq = (c: string, v: string) => { if (c === 'status') status = v; return chain }
      chain.is = () => chain
      chain.order = () => chain
      for (const op of ['update', 'delete', 'insert', 'upsert']) chain[op] = () => { writes.push(op); return chain }
      chain.lte = (_c: string, v: string) => { preds.push((r) => r.scheduled_for <= v); return chain }
      chain.gte = (_c: string, v: string) => { preds.push((r) => r.scheduled_for >= v); return chain }
      chain.lt = (_c: string, v: string) => { preds.push((r) => r.scheduled_for < v); return chain }
      chain.limit = async () => ({ data: (status === 'scheduled' ? ROWS : []).filter((r) => preds.every((p) => p(r))) /* M180: posts cut off part way ('generating') are looked for too; none here */, error: null })
      return chain
    },
  }),
}))

const realFetch = globalThis.fetch
const fetched: string[] = []
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); fetched.length = 0; writes.length = 0; switched = true })
afterEach(() => { globalThis.fetch = realFetch; vi.useRealTimers() })

async function run() {
  const { GET } = await import('./route')
  const res = await GET(new Request('http://aria.test/api/cron/publish-scheduled'))
  return res.json()
}

describe('cron/publish-scheduled', () => {
  it('counts only ok publishes; non-ok and thrown are failed', async () => {
    globalThis.fetch = vi.fn(async (url: string) => {
      fetched.push(url)
      if (url.includes('fresh-1')) return new Response('{}', { status: 200 })
      if (url.includes('fresh-2')) return new Response('{}', { status: 404 })
      throw new Error('network')
    }) as unknown as typeof fetch
    const out = await run()
    expect(out).toMatchObject({ ok: true, published: 1, failed: 2, total: 3 })
  })

  it('switched off: nothing is sent and nothing is written', async () => {
    switched = false
    globalThis.fetch = vi.fn(async (url: string) => { fetched.push(url); return new Response('{}') }) as unknown as typeof fetch
    expect(await run()).toMatchObject({ published: 0 })
    expect([fetched, writes]).toEqual([[], []])
  })

  it('never publishes a post more than 24h overdue; counts it stale and writes nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    globalThis.fetch = vi.fn(async (url: string) => { fetched.push(url); return new Response('{}', { status: 200 }) }) as unknown as typeof fetch
    const out = await run()
    expect(fetched.some((u) => u.includes('may-post') || u.includes('just-stale'))).toBe(false)
    expect(out).toMatchObject({ published: 3, stale: 2, total: 3 })
    expect(writes).toEqual([])
    // MS-FOOD — was one line per stale post, every 5 minutes. Now one line with the count; the ids only in the 09:00 UTC run.
    const said = () => warn.mock.calls.map((c) => String(c[0])).filter((c) => c.includes('stale'))
    expect(said()).toHaveLength(1)
    expect(said()[0]).toContain('2 stale posts'); expect(said()[0]).not.toContain('may-post')
    vi.setSystemTime(new Date('2026-12-19T09:00:20Z')); warn.mockClear(); await run()
    expect(said()).toHaveLength(1); expect(said()[0]).toContain('may-post')
    warn.mockRestore()
  })
})
