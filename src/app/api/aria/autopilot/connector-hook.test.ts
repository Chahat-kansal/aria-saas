// PARITY-11 P2 — the dashboard's approve path for autopilot rows (/api/aria/autopilot PATCH) carries a
// connector proposal out through the broker, only from 'pending', and never lets it be marked
// 'executed' by hand. Other kinds keep their old behaviour.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  row: null as null | Record<string, unknown>,
  executed: [] as string[],
  updates: [] as Array<Record<string, unknown>>,
}))

function fakeSupabase() {
  return {
    from: () => {
      const filters: Record<string, unknown> = {}
      let patch: Record<string, unknown> | null = null
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (c: string, v: unknown) => { filters[c] = v; return q },
        update: (p: Record<string, unknown>) => { patch = p; return q },
        maybeSingle: async () => {
          if (!h.row) return { data: null, error: null }
          if (filters.status !== undefined && h.row.status !== filters.status) return { data: null, error: null }
          if (patch) { h.updates.push(patch); Object.assign(h.row, patch) }
          return { data: { ...h.row }, error: null }
        },
      }
      return q
    },
  }
}

vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (req: Request, ctx: unknown, biz: unknown) => unknown) =>
    (req: Request) => fn(req, {}, { supabase: fakeSupabase(), userId: 'owner-1', businessId: 'biz-1' }),
}))
vi.mock('@/lib/connectors/broker', () => ({
  executeApprovedConnectorCall: async (_b: string, id: string) => { h.executed.push(id); return { status: 'ok', data: { created: true } } },
}))

const { PATCH } = await import('./route')
const patch = async (status: string) => {
  const res = await (PATCH as unknown as (r: Request) => Promise<Response>)(new Request('https://ariaos.site/api/aria/autopilot?id=dec-1', { method: 'PATCH', body: JSON.stringify({ status }) }))
  return { status: res.status, json: await res.json() as Record<string, unknown> }
}

beforeEach(() => { h.executed = []; h.updates = []; h.row = { id: 'dec-1', kind: 'connector_write', status: 'pending' } })

describe('aria/autopilot PATCH — connector proposals', () => {
  it('approve → executes through the broker once', async () => {
    const r = await patch('approved')
    expect(r.status).toBe(200)
    expect(h.executed).toEqual(['dec-1'])
    expect(r.json.connector_result).toEqual({ status: 'done', data: { created: true } })
  })
  it('a second approve (already approved) is refused — no double send', async () => {
    h.row!.status = 'approved'
    const r = await patch('approved')
    expect(r.status).toBe(409)
    expect(h.executed).toHaveLength(0)
  })
  it('cannot be marked executed by hand', async () => {
    const r = await patch('executed')
    expect(r.status).toBe(409)
    expect(h.updates).toHaveLength(0)
  })
  it('other kinds are unchanged', async () => {
    h.row = { id: 'dec-1', kind: 'winback_campaign', status: 'pending' }
    const r = await patch('approved')
    expect(r.status).toBe(200)
    expect(h.executed).toHaveLength(0)
    expect(r.json.connector_result).toBeUndefined()
  })
})
