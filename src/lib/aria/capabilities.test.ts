import { describe, it, expect } from 'vitest'
import { normaliseCapabilityConfig, readCapabilitySettings, capabilityAllowed, saveCapabilitySettings, CAPABILITY_DEFAULTS, ROW_TYPE } from './capabilities'
import { runWebSearch, runWebFetch } from './search/index'

function db(row: { config: unknown } | null, opts: { readError?: boolean; throws?: boolean } = {}) {
  const writes: Array<Record<string, unknown>> = []
  const filters: Record<string, unknown> = {}
  const api = {
    writes, filters,
    from(t: string) {
      if (opts.throws) throw new Error('supabaseUrl is required')
      expect(t).toBe('agent_settings')
      const q: Record<string, unknown> = {
        select: () => q, eq: (k: string, v: unknown) => { filters[k] = v; return q }, limit: () => q,
        maybeSingle: async () => opts.readError ? { data: null, error: { message: 'boom' } } : { data: row, error: null },
        upsert: async (r: Record<string, unknown>) => { writes.push(r); return { error: null } },
      }
      return q
    },
  }
  return api
}

describe('PARITY-14+15 P2 — capability switches', () => {
  it('defaults keep today\'s behaviour: everything on except the NEW browser helper', () => {
    const s = normaliseCapabilityConfig(null)
    expect(s.capabilities).toEqual(CAPABILITY_DEFAULTS)
    expect(s.capabilities.browser_helper).toBe(false)
    expect(s.default_depth).toEqual({ owner: 'quick', manager: 'quick', staff: 'quick' })
  })
  it('stored booleans win; junk is ignored', () => {
    const s = normaliseCapabilityConfig({ capabilities: { web_search: false, voice: 'no', bogus: true }, default_depth: { manager: 'think', staff: 'deep' } })
    expect(s.capabilities.web_search).toBe(false)
    expect(s.capabilities.voice).toBe(true)
    expect(s.default_depth.manager).toBe('think')
    expect(s.default_depth.staff).toBe('quick')
  })
  it('reads the business\'s own owner_capabilities row', async () => {
    const d = db({ config: { capabilities: { connectors: false } } })
    const s = await readCapabilitySettings('biz-1', d as never)
    expect(d.filters).toEqual({ business_id: 'biz-1', agent_type: ROW_TYPE })
    expect(s.capabilities.connectors).toBe(false)
  })
  it('an unreadable row is the DEFAULTS (never switches off what the owner did not), and a thrown client too', async () => {
    expect(await capabilityAllowed('b', 'web_search', db(null, { readError: true }) as never)).toBe(true)
    expect(await capabilityAllowed('b', 'browser_helper', db(null, { throws: true }) as never)).toBe(false)
  })
  it('save never overwrites a row it could not read; a save writes enabled=false so autonomy readers ignore it', async () => {
    await expect(saveCapabilitySettings('b', { capabilities: { voice: false } }, db(null, { readError: true }) as never)).rejects.toThrow(/unreadable/)
    const d = db({ config: { capabilities: { web_search: false } } })
    await saveCapabilitySettings('b', { capabilities: { voice: false } }, d as never)
    expect(d.writes[0]).toMatchObject({ business_id: 'b', agent_type: ROW_TYPE, enabled: false })
    expect((d.writes[0].config as { capabilities: Record<string, boolean> }).capabilities).toMatchObject({ web_search: false, voice: false, connectors: true })
  })
})

describe('the toggle actually gates web search (execution layer)', () => {
  it('off → no paid call, no ledger row, plain words', async () => {
    let paid = 0
    const logs: unknown[] = []
    const r = await runWebSearch({ businessId: 'b', query: 'flat white price Fitzroy' }, {
      env: { ANTHROPIC_API_KEY: 'k' }, capabilityOn: async () => false,
      fetchImpl: (async () => { paid++; return new Response('{}') }) as typeof fetch,
      spend: { check: async () => ({ allowed: true, searchesToday: 0 }), track: async () => undefined },
      log: async row => { logs.push(row); return true },
    })
    expect(paid).toBe(0); expect(logs).toHaveLength(0)
    expect(r).toMatchObject({ disabled: true, source: 'web' })
    expect((r as { error: string }).error).toMatch(/turned off/)
  })
  it('off → a research page read (runWebFetch) is refused too, and never falls back to the direct fetch', async () => {
    let paid = 0
    const r = await runWebFetch({ businessId: 'b', url: 'https://example.com/menu' }, {
      env: { ANTHROPIC_API_KEY: 'k' }, capabilityOn: async () => false,
      fetchImpl: (async () => { paid++; return new Response('{}') }) as typeof fetch,
    })
    expect(paid).toBe(0)
    expect(r).toMatchObject({ kind: 'done', result: { disabled: true } })
  })
})
