import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-ROUND-5 P1 — the trading-hours editor's API: owner-only, writes the business_hours rows
// onboarding seeds, surfaces every Supabase error.

const MY_BIZ = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const state = {
  owner: MY_BIZ as string | null,
  upsertErr: null as null | { message: string },
  readErr: null as null | { message: string },
  upserts: [] as Array<{ rows: unknown[]; opts: unknown }>,
  tzUpdates: [] as unknown[],
  stored: [] as Array<{ business_id: string; day_of_week: number; open_time: string | null; close_time: string | null; is_closed: boolean }>,
  tz: 'Australia/Melbourne' as string | null,
}

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) } }),
}))
vi.mock('@/lib/community/resolveOwnerBusinessId', () => ({ resolveOwnerBusinessId: async () => state.owner }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (t: string) => {
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      q.select = () => q
      q.order = () => q
      q.eq = (c: string, v: unknown) => { f[c] = v; return q }
      q.maybeSingle = async () => ({ data: t === 'businesses' ? { timezone: state.tz } : null, error: null })
      q.upsert = async (rows: Array<{ business_id: string; day_of_week: number; open_time: string | null; close_time: string | null; is_closed: boolean }>, opts: unknown) => {
        state.upserts.push({ rows, opts })
        if (state.upsertErr) return { error: state.upsertErr }
        for (const r of rows) {
          state.stored = state.stored.filter(s => !(s.business_id === r.business_id && s.day_of_week === r.day_of_week))
          state.stored.push(r)
        }
        return { error: null }
      }
      q.update = (row: unknown) => { state.tzUpdates.push(row); return { eq: async () => ({ error: null }) } }
      q.then = (res: (v: unknown) => unknown) => Promise.resolve(
        state.readErr ? { data: null, error: state.readErr } : { data: state.stored.filter(s => s.business_id === f.business_id).sort((a, b) => a.day_of_week - b.day_of_week), error: null },
      ).then(res)
      return q
    },
  },
}))

const WEEK = [1, 2, 3, 4, 5, 6, 0].map(d => d === 0
  ? { day_of_week: 0, is_closed: true, open: '', close: '' }
  : { day_of_week: d, is_closed: false, open: '07:30', close: '17:00' })
const put = (body: unknown) => new Request('http://x/api/settings/trading-hours', { method: 'PUT', body: JSON.stringify(body) })

beforeEach(() => {
  state.owner = MY_BIZ; state.upsertErr = null; state.readErr = null
  state.upserts = []; state.tzUpdates = []; state.stored = []; state.tz = 'Australia/Melbourne'
})

describe('/api/settings/trading-hours', () => {
  it('saves seven rows into business_hours on (business_id, day_of_week), closed day with null times', async () => {
    const { PUT } = await import('./route')
    const res = await PUT(put({ days: WEEK }), undefined as never)
    expect(res.status).toBe(200)
    expect(state.upserts).toHaveLength(1)
    expect(state.upserts[0].opts).toEqual({ onConflict: 'business_id,day_of_week' })
    const rows = state.upserts[0].rows as Array<Record<string, unknown>>
    expect(rows).toHaveLength(7)
    expect(rows.every(r => r.business_id === MY_BIZ)).toBe(true)
    expect(rows.find(r => r.day_of_week === 0)).toMatchObject({ is_closed: true, open_time: null, close_time: null })
    expect(rows.find(r => r.day_of_week === 1)).toMatchObject({ is_closed: false, open_time: '07:30', close_time: '17:00' })
    const body = await res.json()
    expect(body.hours).toHaveLength(7)
  })
  it('not the owner → 403 and nothing is written', async () => {
    state.owner = null
    const { PUT, GET } = await import('./route')
    expect((await PUT(put({ days: WEEK }), undefined as never)).status).toBe(403)
    expect((await GET(new Request('http://x'), undefined as never)).status).toBe(403)
    expect(state.upserts).toHaveLength(0)
  })
  it('a write error is returned, never a 200', async () => {
    state.upsertErr = { message: 'boom' }
    const { PUT } = await import('./route')
    const res = await PUT(put({ days: WEEK }), undefined as never)
    expect(res.status).toBe(500)
    expect((await res.json()).error).toMatch(/boom/)
  })
  it('a read error on GET is returned, not an empty week', async () => {
    state.readErr = { message: 'rls' }
    const { GET } = await import('./route')
    const res = await GET(new Request('http://x'), undefined as never)
    expect(res.status).toBe(500)
  })
  it('close before open → 400 naming the day, nothing written', async () => {
    const { PUT } = await import('./route')
    const bad = WEEK.map(d => d.day_of_week === 3 ? { ...d, open: '18:00', close: '09:00' } : d)
    const res = await PUT(put({ days: bad }), undefined as never)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/Wednesday/)
    expect(state.upserts).toHaveLength(0)
  })
  it('fewer than seven days → 400', async () => {
    const { PUT } = await import('./route')
    expect((await PUT(put({ days: WEEK.slice(0, 6) }), undefined as never)).status).toBe(400)
  })
  it('time zone: an Australian zone is written; a foreign one is refused', async () => {
    const { PUT } = await import('./route')
    expect((await PUT(put({ days: WEEK, timezone: 'Australia/Perth' }), undefined as never)).status).toBe(200)
    expect(state.tzUpdates).toEqual([{ timezone: 'Australia/Perth' }])
    state.tzUpdates = []
    expect((await PUT(put({ days: WEEK, timezone: 'America/New_York' }), undefined as never)).status).toBe(400)
    expect(state.tzUpdates).toEqual([])
  })
  it('the same zone as today is not re-written', async () => {
    const { PUT } = await import('./route')
    expect((await PUT(put({ days: WEEK, timezone: 'Australia/Melbourne' }), undefined as never)).status).toBe(200)
    expect(state.tzUpdates).toEqual([])
  })
})
