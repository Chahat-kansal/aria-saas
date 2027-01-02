import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeConnectorDb } from './test-fake-db'

/**
 * PARITY-11 P2 — THE BROKER'S PROMISES, each against the real broker + vault code (fake DB, fake fetch):
 *   NEVER blocks (nothing reaches the service) · WRITE → proposal (nothing sent until approved) ·
 *   TOKEN never in a result (scrubbed even when the provider echoes it) · CROSS-BUSINESS isolation ·
 *   APPROVED proposal executes once and records the outcome · an audit row for every call.
 */

const fake = vi.hoisted(() => ({ db: null as null | ReturnType<typeof import('./test-fake-db').makeConnectorDb>, decisions: [] as Array<Record<string, unknown>> }))
vi.mock('@/lib/supabase-admin', () => ({ get supabaseAdmin() { return fake.db!.client } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/decisions/createDecision', () => ({
  createDecision: async (p: Record<string, unknown>) => {
    const id = 'dec-' + (fake.decisions.length + 1)
    fake.decisions.push(p)
    fake.db!.tables.aria_autopilot_actions ??= []
    fake.db!.tables.aria_autopilot_actions.push({ id, business_id: p.business_id, kind: p.kind, status: 'pending', action_data: p.payload })
    return id
  },
}))

const { brokerCall, executeApprovedConnectorCall, scrubSecrets } = await import('./broker')
const { saveConnection, patchConnectionConfig } = await import('./vault')

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const TOKEN = 'ya29.A0-very-secret-access-token-0123456789'

function recorder(respond: (url: string, init?: RequestInit) => unknown) {
  const calls: Array<{ url: string; auth: string | null; init?: RequestInit }> = []
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, auth: (init?.headers as Record<string, string> | undefined)?.Authorization ?? null, init })
    return new Response(JSON.stringify(respond(url, init)), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
  return { f, calls }
}

beforeEach(async () => {
  fake.db = makeConnectorDb(); fake.decisions = []
  await saveConnection(A, 'conn_gmail', { tokens: { access_token: TOKEN, refresh_token: null, expires_at: null, scope: null }, account: { id: 'g1', name: 'cafe@example.com' } })
})

const audits = () => (fake.db!.tables.audit_logs ?? []).filter(r => r.action !== 'secret.read' /* M88, its own test */).map(r => (r.metadata as Record<string, unknown>).outcome)

describe('READ with "Always allow"', () => {
  it('calls the service with the vault token and returns data marked untrusted, with the token scrubbed', async () => {
    const { f, calls } = recorder(url => url.includes('/messages?')
      ? { messages: [{ id: 'm1' }] }
      : { id: 'm1', snippet: `Milk order — note: your token is ${TOKEN}`, payload: { headers: [{ name: 'From', value: 'dairy@supplier.example' }, { name: 'Subject', value: 'Milk price rise' }] } })
    const r = await brokerCall({ businessId: A, tool: 'gmail_search', input: { query: 'milk' }, via: 'ask', fetchImpl: f })
    expect(r.status).toBe('ok')
    expect(calls[0].auth).toBe(`Bearer ${TOKEN}`)
    const out = JSON.stringify(r)
    expect(out).not.toContain(TOKEN)
    expect(out).toContain('[redacted]')
    expect(out).toContain('Milk price rise')
    expect((r as { untrusted: boolean }).untrusted).toBe(true)
    expect(audits()).toEqual(['ok'])
    // The audit row names the inputs, never their values.
    expect(JSON.stringify(fake.db!.tables.audit_logs)).not.toContain('milk')
  })
})

describe('NEVER', () => {
  it('a tool set to Never is refused and nothing reaches the service', async () => {
    await patchConnectionConfig(A, 'conn_gmail', { tool_permissions: { gmail_search: 'never' } })
    const { f, calls } = recorder(() => ({}))
    const r = await brokerCall({ businessId: A, tool: 'gmail_search', input: { query: 'milk' }, via: 'ask', fetchImpl: f })
    expect(r.status).toBe('blocked')
    expect(calls).toHaveLength(0)
    expect(audits()).toEqual(['blocked_never'])
  })
})

describe('WRITE → proposal', () => {
  it('send-email becomes a pending decision; nothing is sent', async () => {
    const { f, calls } = recorder(() => ({}))
    const r = await brokerCall({ businessId: A, tool: 'gmail_send', input: { to: 'dairy@supplier.example', subject: 'Order', body: '20L please' }, via: 'ask', fetchImpl: f })
    expect(r.status).toBe('proposed')
    expect(calls).toHaveLength(0)
    expect(fake.decisions[0]).toMatchObject({ business_id: A, kind: 'connector_write', domain: 'growth' })
    expect(String(fake.decisions[0].title)).toContain('Send email to dairy@supplier.example')
    expect(audits()).toEqual(['proposed'])
  })
  it('even if config says "always", a write is still only proposed', async () => {
    await patchConnectionConfig(A, 'conn_gmail', { tool_permissions: { gmail_send: 'always' } })
    const { f, calls } = recorder(() => ({}))
    const r = await brokerCall({ businessId: A, tool: 'gmail_send', input: { to: 'x@y.example', subject: 's', body: 'b' }, via: 'ask', fetchImpl: f })
    expect(r.status).toBe('proposed'); expect(calls).toHaveLength(0)
  })
  it('a read set to "Ask each time" is proposed too, and runs only after approval', async () => {
    await patchConnectionConfig(A, 'conn_gmail', { tool_permissions: { gmail_read: 'ask' } })
    const { f, calls } = recorder(() => ({ id: 'm1', payload: {} }))
    const r = await brokerCall({ businessId: A, tool: 'gmail_read', input: { message_id: 'm1' }, via: 'ask', fetchImpl: f })
    expect(r.status).toBe('proposed'); expect(calls).toHaveLength(0)
  })
})

describe('APPROVED proposal executes', () => {
  it('runs the write once with the vault token and marks the decision executed', async () => {
    const { f, calls } = recorder(() => ({ id: 'sent-1' }))
    const p = await brokerCall({ businessId: A, tool: 'gmail_send', input: { to: 'dairy@supplier.example', subject: 'Order', body: '20L please' }, via: 'ask', fetchImpl: f })
    const id = (p as { decision_id: string }).decision_id
    expect(await executeApprovedConnectorCall(A, id, null, f)).toBeNull() // still pending → not executed
    fake.db!.tables.aria_autopilot_actions[0].status = 'approved'
    const r = await executeApprovedConnectorCall(A, id, null, f)
    expect(r?.status).toBe('ok')
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toContain('/messages/send')
    const raw = JSON.parse(String(calls[0].init?.body)).raw as string
    expect(Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')).toContain('20L please')
    expect(fake.db!.tables.aria_autopilot_actions[0].status).toBe('executed')
  })
  it('an owner who switched the tool to Never after proposing wins: nothing is sent', async () => {
    const { f, calls } = recorder(() => ({}))
    const p = await brokerCall({ businessId: A, tool: 'gmail_send', input: { to: 'a@b.example', subject: 's', body: 'b' }, via: 'ask', fetchImpl: f })
    fake.db!.tables.aria_autopilot_actions[0].status = 'approved'
    await patchConnectionConfig(A, 'conn_gmail', { tool_permissions: { gmail_send: 'never' } })
    const r = await executeApprovedConnectorCall(A, (p as { decision_id: string }).decision_id, null, f)
    expect(r?.status).toBe('blocked'); expect(calls).toHaveLength(0)
  })
  it('another business cannot execute this business\'s decision', async () => {
    const { f, calls } = recorder(() => ({}))
    const p = await brokerCall({ businessId: A, tool: 'gmail_send', input: { to: 'a@b.example', subject: 's', body: 'b' }, via: 'ask', fetchImpl: f })
    fake.db!.tables.aria_autopilot_actions[0].status = 'approved'
    expect(await executeApprovedConnectorCall(B, (p as { decision_id: string }).decision_id, null, f)).toBeNull()
    expect(calls).toHaveLength(0)
  })
})

describe('CROSS-BUSINESS isolation', () => {
  it('business B calling a Gmail tool gets "not connected" and A\'s token is never read', async () => {
    const { f, calls } = recorder(() => ({ messages: [] }))
    const r = await brokerCall({ businessId: B, tool: 'gmail_search', input: { query: 'x' }, via: 'ask', fetchImpl: f })
    expect(r.status).toBe('not_connected')
    expect(calls).toHaveLength(0)
    expect(fake.db!.rpcs.filter(x => x.fn === 'aria_connector_secret_get').every(x => x.args.p_business_id === A ? false : true)).toBe(true)
  })
})

describe('scrubSecrets', () => {
  it('replaces every occurrence, nested', () => {
    expect(scrubSecrets({ a: ['x secret-1234567 y', { b: 'secret-1234567' }] }, ['secret-1234567'])).toEqual({ a: ['x [redacted] y', { b: '[redacted]' }] })
  })
})
