/** SPEED-2 — the owner's screen never waits behind Aria's background work, and nothing is read for a remark that is never shown. */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ reads: 0, make: (): Promise<string> => Promise.resolve('{}') }))
vi.mock('@/lib/aria/get-business-context', () => ({ getBusinessContext: () => { h.reads++; return h.make() }, hasEnoughData: () => true }))
import { _clearSharedContext, sharedBusinessContext } from '@/lib/aria/shared-business-context'
import { freshFetch } from '@/lib/supabase-fresh'
import { LANE_WIDTH, inSlowLane } from './slow-lane'

const tick = () => new Promise(r => setTimeout(r, 0))
describe('the slow lane', () => {
  let open: Array<(ok?: boolean) => void>, started: number
  beforeEach(() => { open = []; started = 0; vi.stubGlobal('fetch', () => { started++; return new Promise((ok, no) => open.push((good = true) => (good ? ok(new Response('[]')) : no(new Error('down'))))) }) })
  afterEach(() => vi.unstubAllGlobals())
  it('sends a few background reads at a time and all of them in the end; the owner’s own read goes straight through', async () => {
    const all = inSlowLane(() => Promise.all(Array.from({ length: 10 }, (_, i) => freshFetch('https://db/rest/v1/t' + i))))
    await tick(); expect(started).toBe(LANE_WIDTH)
    void freshFetch('https://db/rest/v1/pos_sales'); await tick(); expect(started).toBe(LANE_WIDTH + 1)
    while (started < 11 || open.length) { open.splice(0).forEach(f => f()); await tick() }
    expect(await all).toHaveLength(10)
  })
  it('a read that fails gives its place back, and a write never waits', async () => {
    const run = inSlowLane(() => Promise.allSettled(Array.from({ length: LANE_WIDTH + 2 }, (_, i) => freshFetch('https://db/t' + i))))
    await tick(); void inSlowLane(() => freshFetch('https://db/w', { method: 'POST' })).catch(() => {}); await tick(); expect(started).toBe(LANE_WIDTH + 1)
    open.splice(0).forEach(f => f(false)); await tick(); expect(started).toBe(LANE_WIDTH + 3); open.splice(0).forEach(f => f())
    expect((await run).filter(r => r.status === 'fulfilled')).toHaveLength(2)
  })
})
describe('one picture of the business for every card that asks at once', () => {
  beforeEach(() => { _clearSharedContext(); h.reads = 0; h.make = () => Promise.resolve('{}') })
  it('is read once, again after 5 minutes, again when asked afresh, and apart for each business', async () => {
    await Promise.all([1, 2, 3].map(() => sharedBusinessContext('a', { now: 0 }))); expect(h.reads).toBe(1)
    await sharedBusinessContext('a', { now: 6 * 60_000 }); expect(h.reads).toBe(2)
    await sharedBusinessContext('a', { now: 6 * 60_000, fresh: true }); await sharedBusinessContext('b', { now: 6 * 60_000 }); expect(h.reads).toBe(4)
  })
  it('a failed read is not kept', async () => { h.make = () => Promise.reject(new Error('x')); await expect(sharedBusinessContext('a')).rejects.toThrow('x'); h.make = () => Promise.resolve('ok'); expect(await sharedBusinessContext('a')).toBe('ok') })
})
describe('page-insight', () => {
  const src = readFileSync('src/app/api/aria/page-insight/route.ts', 'utf8')
  it('lists exactly the pages it has something to say about, and stops there before it reads the business', () => {
    const listed = [...src.match(/PAGES_WITH_A_REMARK = new Set\(\[([^\]]+)\]/)![1].matchAll(/'([^']+)'/g)].map(m => m[1])
    const branches = [...src.matchAll(/if \((page === '[^)]*)\) \{/g)].flatMap(m => [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]))
    expect(listed.sort()).toEqual(branches.sort()); expect(listed.length).toBeGreaterThan(25)
    expect(src.indexOf('!PAGES_WITH_A_REMARK.has(page)')).toBeLessThan(src.indexOf('sharedBusinessContext(business_id'))
  })
})
describe('the roster opens on the site looked at last', () => {
  it('for this business only, and storage that is off changes nothing', async () => {
    const { keepSite, recallSite } = await import('@/lib/staff/last-site'), box = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v), removeItem: (k: string) => void box.delete(k) })
    keepSite('b1', 's1'); expect([recallSite('b1'), recallSite('b2'), recallSite(null)]).toEqual(['s1', null, null]); keepSite('b1', null); expect(recallSite('b1')).toBeNull()
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('off') }, setItem: () => { throw new Error('off') } }); keepSite('b1', 's1'); expect(recallSite('b1')).toBeNull(); vi.unstubAllGlobals()
  })
})
