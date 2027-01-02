import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeConnectorDb } from './test-fake-db'

// M51 — calls per key and the developer page, and no secret in either.
const fake = vi.hoisted(() => ({ db: null as null | ReturnType<typeof import('./test-fake-db').makeConnectorDb> }))
vi.mock('@/lib/supabase-admin', () => ({ get supabaseAdmin() { return fake.db!.client } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/aria/revenue-snapshot', () => ({ getRevenueSnapshot: async () => ({ date: 'd', revenue: 912.5, transaction_count: 3 }), getRevenueForRange: async () => ({}) }))
vi.mock('@/lib/api/with-error-capture', () => ({ withBusinessContext: (_n: string, f: unknown) => (req: Request) => (f as (...a: unknown[]) => Promise<Response>)(req, {}, { businessId: 'b1', userId: 'u1' }) }))
const { createMcpToken, handleMcpMessage } = await import('./mcp-server')
const { mcpUse, recentMcpCalls } = await import('./mcp-usage')
const { GET: keysGet } = await import('@/app/api/connectors/mcp-tokens/route')
const { GET: callsGet } = await import('@/app/api/connectors/mcp-tokens/calls/route')

const say = (key: string, name: string, args: object = {}) => handleMcpMessage('b1', key, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
const stamp = (iso = new Date().toISOString()) => { for (const a of fake.db!.tables.audit_logs ?? []) a.created_at ??= iso }
beforeEach(() => { fake.db = makeConnectorDb() })

describe('MCP use', () => {
  it('counts each key on its own, today and in 30 days, and only this shop', async () => {
    await say('k1', 'revenue_snapshot'); stamp(new Date(Date.now() - 3 * 86_400_000).toISOString())
    await say('k1', 'revenue_snapshot'); await say('k2', 'revenue_snapshot'); stamp()
    fake.db!.tables.audit_logs.push({ business_id: 'b2', action: 'mcp.tool_call', metadata: { token_id: 'k1' }, created_at: new Date().toISOString() })
    expect(await mcpUse('b1', ['k1', 'k2'], 'Australia/Melbourne')).toEqual({ k1: { today: 1, month: 2 }, k2: { today: 1, month: 1 } })
  })
  it('shows the tool, the names sent and how it went; never a key, a value or an answer', async () => {
    const made = await createMcpToken('b1', 'My Claude')
    await say(made.view.id, 'revenue_snapshot', { date: '2027-01-01', [made.token]: 'x' })
    await say(made.view.id, made.token); stamp()
    const [a, b] = (await recentMcpCalls('b1', null)).sort((x, y) => (x.outcome === 'ok' ? -1 : 1) - (y.outcome === 'ok' ? -1 : 1))
    expect(a).toMatchObject({ tool: 'revenue_snapshot', outcome: 'ok', sent: ['date', 'not shown'], ms: expect.any(Number) })
    expect(b).toMatchObject({ tool: 'a tool Aria does not have', outcome: 'bad_args' })
    for (const r of [await keysGet(new Request('http://x')), await callsGet(new Request('http://x'))]) {
      const text = await r.text(), secret = made.token.split('_').slice(3).join('_')
      expect(secret.length).toBeGreaterThan(20) // the secret can hold a '_' of its own: cut there, one run in many looked for a single character
      expect(r.status).toBe(200); expect(text).not.toContain(made.token); expect(text).not.toContain(secret.slice(0, 20)); expect(text).not.toMatch(/sha256/); expect(text).not.toContain('912.5'); expect(text).not.toContain('2027-01-01')
    }
  })
  it('a key id that is not one is refused', async () => { expect((await callsGet(new Request("http://x?key=1' or 1"))).status).toBe(400) })
})
