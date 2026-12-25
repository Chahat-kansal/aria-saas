import { describe, it, expect, vi } from 'vitest'
const row = vi.hoisted(() => ({ v: null as unknown, since: '' }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => { const q: Record<string, any> = {}; for (const k of ['select', 'eq', 'order', 'limit']) q[k] = () => q; q.gte = (_: string, s: string) => { row.since = s; return q }; q.maybeSingle = async () => ({ data: row.v, error: null }); return q } } }))
const { recentBriefPage } = await import('./brief-reuse')
describe('MIND-4 a recent brief is shown again', () => {
  it('returns the stored page, and only looks back six hours', async () => {
    row.v = { confidence_map: { run_meta: { page: { briefing: 'Quiet week.', recommendations: [] } } } }
    expect((await recentBriefPage('b', Date.parse('2026-12-25T06:00:00Z')))?.briefing).toBe('Quiet week.')
    expect(row.since).toBe('2026-12-25T00:00:00.000Z')
  })
  it('an older row without a page, or no row, makes a new one', async () => {
    row.v = { confidence_map: { run_meta: {} } }; expect(await recentBriefPage('b')).toBeNull()
    row.v = null; expect(await recentBriefPage('b')).toBeNull()
  })
})
