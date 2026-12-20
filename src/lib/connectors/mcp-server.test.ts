import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeConnectorDb } from './test-fake-db'

/**
 * PARITY-11 P4 — Aria as an MCP server: keys (shown once, hash stored, revocable), read-only tools
 * scoped to the key's business, writes as proposals only, and the HTTP endpoint end to end.
 */
const fake = vi.hoisted(() => ({
  db: null as null | ReturnType<typeof import('./test-fake-db').makeConnectorDb>,
  revenueCalls: [] as Array<{ b: string; d: string }>,
  decisions: [] as Array<Record<string, unknown>>,
}))
vi.mock('@/lib/supabase-admin', () => ({ get supabaseAdmin() { return fake.db!.client } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/aria/revenue-snapshot', () => ({
  getRevenueSnapshot: async (b: string, d: string) => { fake.revenueCalls.push({ b, d }); return { date: d, revenue: b === A ? 954 : 1, transaction_count: b === A ? 34 : 1 } },
  getRevenueForRange: async (b: string, s: string, e: string) => ({ start_date: s, end_date: e, revenue: b === A ? 4446.9 : 1, transaction_count: 120 }),
}))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: async (p: Record<string, unknown>) => { fake.decisions.push(p); return 'dec-mcp-1' } }))
vi.mock('@/lib/aria-tools', () => ({ executePOSTool: async (_n: string, _i: unknown, b: string) => ({ products: b === A ? [{ name: 'Oat milk', stock_quantity: 2, reorder_point: 6, cost_price: 1.2, price: 4 }] : [], count: b === A ? 1 : 0 }) }))

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

const { createMcpToken, authenticateMcpToken, revokeMcpToken, listMcpTokens, handleMcpMessage, ARIA_MCP_TOOLS } = await import('./mcp-server')
const { POST } = await import('@/app/api/public/mcp/route')

beforeEach(() => { fake.db = makeConnectorDb(); fake.revenueCalls = []; fake.decisions = [] })

const rpc = async (token: string | null, body: unknown) => {
  const res = await POST(new Request('https://www.ariaos.site/api/public/mcp', { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }))
  return { status: res.status, json: res.status === 202 ? null : await res.json() as Record<string, unknown> }
}

describe('keys', () => {
  it('a key is returned once and only its SHA-256 is stored', async () => {
    const { token, view } = await createMcpToken(A, 'My Claude')
    expect(token).toMatch(/^aria_mcp_[0-9a-f]{32}_[A-Za-z0-9_-]{43}$/)
    expect(JSON.stringify(fake.db!.tables.pos_oauth_integrations)).not.toContain(token)
    expect(JSON.stringify(await listMcpTokens(A))).not.toContain(token)
    expect(view.hint).toBe('…' + token.slice(-4))
    expect(await authenticateMcpToken(token)).toEqual({ businessId: A, tokenId: view.id })
  })
  it('a revoked, tampered or other-business key is refused', async () => {
    const a = await createMcpToken(A, 'a')
    const b = await createMcpToken(B, 'b')
    const tampered = a.token.slice(0, -1) + (a.token.endsWith('A') ? 'B' : 'A')
    expect(await authenticateMcpToken(tampered)).toBeNull()
    // B's secret on A's row id → refused (the row id only finds the row; the hash authenticates).
    const forged = a.token.split('_').slice(0, 3).join('_') + '_' + b.token.split('_').slice(3).join('_')
    expect(await authenticateMcpToken(forged)).toBeNull()
    expect(await revokeMcpToken(A, a.view.id)).toBe(true)
    expect(await authenticateMcpToken(a.token)).toBeNull()
    expect(await authenticateMcpToken(b.token)).toEqual({ businessId: B, tokenId: b.view.id })
    expect(await authenticateMcpToken('nope')).toBeNull()
  })
})

describe('tools', () => {
  it('every tool but propose_action is marked read-only', () => {
    for (const t of ARIA_MCP_TOOLS) expect(t.annotations.readOnlyHint).toBe(t.name !== 'propose_action')
  })
  it('a key only ever reads its own business', async () => {
    const r = await handleMcpMessage(A, 't', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'revenue_snapshot', arguments: { date: '2026-12-20', business_id: B } } })
    expect((r!.result as { structuredContent: { takings_aud: number } }).structuredContent.takings_aud).toBe(954)
    expect(fake.revenueCalls).toEqual([{ b: A, d: '2026-12-20' }])
  })
  it('propose_action creates a proposal only, and says nothing changed', async () => {
    const r = await handleMcpMessage(A, 't', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'propose_action', arguments: { title: 'Raise flat white to $5.50' } } })
    const sc = (r!.result as { structuredContent: { proposed: boolean; note: string } }).structuredContent
    expect(sc.proposed).toBe(true)
    expect(sc.note).toMatch(/Nothing has changed/)
    expect(fake.decisions[0]).toMatchObject({ business_id: A, kind: 'mcp_proposal' })
  })
  it('stock_levels never passes cost through', async () => {
    const r = await handleMcpMessage(A, 't', { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'stock_levels', arguments: { low_stock_only: true } } })
    const text = JSON.stringify(r)
    expect(text).toContain('Oat milk'); expect(text).not.toContain('cost_price')
  })
  it('every call writes one audit row with argument names, not values', async () => {
    await handleMcpMessage(A, 't', { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'revenue_range', arguments: { from: '2026-12-14', to: '2026-12-20' } } })
    const rows = fake.db!.tables.audit_logs
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ business_id: A, action: 'mcp.tool_call' })
    expect(JSON.stringify(rows[0])).not.toContain('2026-12-14')
  })
})

describe('HTTP endpoint', () => {
  it('no key → 401; a valid key → initialize, tools/list, tools/call; a notification → 202', async () => {
    expect((await rpc(null, { jsonrpc: '2.0', id: 1, method: 'initialize' })).status).toBe(401)
    const { token } = await createMcpToken(A, 'x')
    const init = await rpc(token, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
    expect(init.status).toBe(200)
    expect((init.json!.result as { serverInfo: { name: string } }).serverInfo.name).toBe('aria-os')
    expect((await rpc(token, { jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202)
    const list = await rpc(token, { jsonrpc: '2.0', id: 2, method: 'tools/list' })
    expect(((list.json!.result as { tools: unknown[] }).tools).length).toBe(ARIA_MCP_TOOLS.length)
    const call = await rpc(token, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'revenue_snapshot', arguments: {} } })
    expect(JSON.stringify(call.json)).toContain('takings_aud')
  })
})
