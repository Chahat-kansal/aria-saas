import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({}) } }))
import { pollBatchResults } from './aria-batch'

const answer = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
afterEach(() => vi.unstubAllGlobals())

describe('B11 — an old batch with no results is closed, not an error every night', () => {
  it('ended without a results link → no results, and nothing else is fetched', async () => {
    const f = vi.fn(async () => answer(200, { processing_status: 'ended' }))
    vi.stubGlobal('fetch', f)
    expect(await pollBatchResults('old')).toEqual([])
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('unknown batch → no results; still running → null; provider down → throws (try again tomorrow)', async () => {
    vi.stubGlobal('fetch', async () => answer(404, {}))
    expect(await pollBatchResults('gone')).toEqual([])
    vi.stubGlobal('fetch', async () => answer(200, { processing_status: 'in_progress' }))
    expect(await pollBatchResults('new')).toBeNull()
    vi.stubGlobal('fetch', async () => answer(529, {}))
    await expect(pollBatchResults('x')).rejects.toThrow(/529/)
  })
  it('a finished batch still returns its lines', async () => {
    vi.stubGlobal('fetch', async (u: string) => (String(u).includes('results') ? answer(200, '{"custom_id":"A"}\n{"custom_id":"B"}\n') : answer(200, { processing_status: 'ended', results_url: 'https://r/results' })))
    expect(await pollBatchResults('ok')).toEqual([{ custom_id: 'A' }, { custom_id: 'B' }])
  })
})
