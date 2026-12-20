import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeConnectorDb } from './test-fake-db'

/**
 * PARITY-11 P1 — the directory, the vault and the custom-connector URL guard.
 * Mutation check recorded in docs/aria/RUN-PARITY-11.md.
 */

const fake = vi.hoisted(() => ({ db: null as null | ReturnType<typeof import('./test-fake-db').makeConnectorDb> }))
vi.mock('@/lib/supabase-admin', () => ({ get supabaseAdmin() { return fake.db!.client } }))

const { buildCards } = await import('./directory')
const { CONNECTORS, connectorByKey, missingEnv } = await import('./catalog')
const { clampMode, effectiveMode, defaultMode } = await import('./permissions')
const { buildAuthorizeUrl, exchangeCode } = await import('./oauth')
const { saveConnection, resolveCredential, disconnect, listConnections } = await import('./vault')
const { assertSafeMcpUrl, isPrivateAddress } = await import('./mcp-client')

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const SECRET = 'ya29.SECRET-ACCESS-TOKEN-abcdefghijklmnop'

beforeEach(() => { fake.db = makeConnectorDb() })

describe('directory cards — honest states, nothing secret', () => {
  it('a connector whose app keys are missing says "needs setup" and cannot connect', () => {
    const cards = buildCards([], {}, {})
    const gmail = cards.find(c => c.key === 'gmail')!
    expect(gmail.state).toBe('needs_setup')
    expect(gmail.can_connect).toBe(false)
    expect(missingEnv(connectorByKey('gmail')!, {})).toEqual(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'])
  })
  it('with keys set it is connectable; delivery platforms are partner-only with no button', () => {
    const cards = buildCards([], {}, { GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'y' })
    expect(cards.find(c => c.key === 'gmail')!.can_connect).toBe(true)
    for (const k of ['deliveroo', 'uber_eats', 'doordash']) {
      const c = cards.find(x => x.key === k)!
      expect(c.state).toBe('partner_only')
      expect(c.can_connect).toBe(false)
    }
  })
  it('every brief connector has a card (Xero, MYOB, Gmail, Calendar, Drive, Outlook, Shopify, Square, delivery, Slack, Custom MCP)', () => {
    const keys = CONNECTORS.map(c => c.key)
    for (const k of ['xero', 'myob', 'gmail', 'google_calendar', 'google_drive', 'outlook', 'shopify', 'square', 'deliveroo', 'uber_eats', 'doordash', 'slack', 'custom_mcp']) expect(keys).toContain(k)
  })
  it('a connected card lists tools with permissions and carries no credential field', () => {
    const row = { id: 'r1', business_id: A, integration_key: 'conn_gmail', status: 'connected', token_expires_at: null, scopes: [], external_account_id: 's', external_account_name: 'cafe@example.com', config: { tool_permissions: { gmail_search: 'never' } }, last_sync_at: null, last_error: null, vault_saved_at: '2026-12-21T00:00:00Z' }
    const card = buildCards([row], {}, { GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'y' }).find(c => c.key === 'gmail')!
    expect(card.state).toBe('connected')
    expect(card.account).toBe('cafe@example.com')
    expect(card.tools.find(t => t.name === 'gmail_search')!.mode).toBe('never')
    expect(card.tools.find(t => t.name === 'gmail_send')!.can_always).toBe(false)
    expect(JSON.stringify(card)).not.toMatch(/token_encrypted|secret_id|auth_state/)
  })
})

describe('permissions', () => {
  it('a write can never be "always"; reads of verified connectors default to always, custom to ask', () => {
    expect(clampMode({ access: 'write' }, 'always')).toBe('ask')
    expect(clampMode({ access: 'read' }, 'always')).toBe('always')
    expect(defaultMode({ access: 'read' }, 'verified')).toBe('always')
    expect(defaultMode({ access: 'read' }, 'external_unverified')).toBe('ask')
    expect(effectiveMode({ name: 'x', access: 'write' }, 'verified', { tool_permissions: { x: 'always' } })).toBe('ask')
  })
})

describe('OAuth', () => {
  const env = { GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsec', XERO_CLIENT_ID: 'xid', XERO_CLIENT_SECRET: 'xsec', NEXT_PUBLIC_APP_URL: 'https://www.ariaos.site/' }
  it('builds the authorize URL with the one callback, the signed state and offline access', () => {
    const u = new URL(buildAuthorizeUrl(connectorByKey('gmail')!, 'STATE.sig', env))
    expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(u.searchParams.get('redirect_uri')).toBe('https://www.ariaos.site/api/connectors/callback')
    expect(u.searchParams.get('state')).toBe('STATE.sig')
    expect(u.searchParams.get('access_type')).toBe('offline')
    expect(u.searchParams.get('scope')).toContain('gmail.readonly')
  })
  it('refuses to build one when the app keys are missing', () => {
    expect(() => buildAuthorizeUrl(connectorByKey('gmail')!, 's', {})).toThrow(/needs setup/)
  })
  it('Xero code exchange uses Basic auth and the same redirect_uri', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const f = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ access_token: 'AT', refresh_token: 'RT', expires_in: 1800 }), { status: 200 }) }) as unknown as typeof fetch
    const t = await exchangeCode(connectorByKey('xero')!, 'CODE', f, env)
    expect(t.access_token).toBe('AT'); expect(t.refresh_token).toBe('RT')
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Basic ' + Buffer.from('xid:xsec').toString('base64'))
    expect(String(calls[0].init.body)).toContain('redirect_uri=https%3A%2F%2Fwww.ariaos.site%2Fapi%2Fconnectors%2Fcallback')
  })
})

describe('vault — tokens only in Vault, scoped by business', () => {
  it('saveConnection writes NO token into the table row; the secret goes through the Vault function', async () => {
    await saveConnection(A, 'conn_gmail', { tokens: { access_token: SECRET, refresh_token: 'refresh-SECRET-123456', expires_at: null, scope: 'a b' }, account: { id: '1', name: 'cafe@example.com' } })
    const rowWrites = JSON.stringify(fake.db!.writes)
    expect(rowWrites).not.toContain(SECRET)
    expect(rowWrites).not.toContain('refresh-SECRET-123456')
    expect(fake.db!.rpcs.filter(r => r.fn === 'aria_connector_secret_put').map(r => r.args.p_kind)).toEqual(['access', 'refresh'])
    const rows = await listConnections(A)
    expect(JSON.stringify(rows)).not.toContain(SECRET)
  })
  it('business B can never resolve business A\'s credential', async () => {
    await saveConnection(A, 'conn_gmail', { tokens: { access_token: SECRET, refresh_token: null, expires_at: null, scope: null } })
    expect((await resolveCredential(A, 'conn_gmail'))?.accessToken).toBe(SECRET)
    expect(await resolveCredential(B, 'conn_gmail')).toBeNull()
  })
  it('disconnect deletes the Vault secrets and marks the row revoked (a status the CHECK allows)', async () => {
    await saveConnection(A, 'conn_gmail', { tokens: { access_token: SECRET, refresh_token: 'refresh-SECRET-123456', expires_at: null, scope: null } })
    const r = await disconnect(A, 'conn_gmail')
    expect(r.secretsDeleted).toBe(2)
    expect(fake.db!.tables.pos_oauth_integrations[0].status).toBe('revoked')
    expect(await resolveCredential(A, 'conn_gmail')).toBeNull()
  })
  it('an expiring token is refreshed and the new one written back to Vault', async () => {
    process.env.GOOGLE_CLIENT_ID = 'gid'; process.env.GOOGLE_CLIENT_SECRET = 'gsec'
    await saveConnection(A, 'conn_gcal', { tokens: { access_token: 'old-access-token-xyz', refresh_token: 'refresh-token-abcdef', expires_at: new Date(Date.now() + 10_000).toISOString(), scope: null } })
    const f = (async () => new Response(JSON.stringify({ access_token: 'new-access-token-xyz', expires_in: 3600 }), { status: 200 })) as unknown as typeof fetch
    const c = await resolveCredential(A, 'conn_gcal', { fetchImpl: f })
    expect(c?.accessToken).toBe('new-access-token-xyz')
    expect(fake.db!.vault.get(`conn:${A}:conn_gcal:access`)).toBe('new-access-token-xyz')
    expect(fake.db!.vault.get(`conn:${A}:conn_gcal:refresh`)).toBe('refresh-token-abcdef')
    delete process.env.GOOGLE_CLIENT_ID; delete process.env.GOOGLE_CLIENT_SECRET
  })
})

describe('custom connector URL guard (SSRF)', () => {
  const pub = async () => ['93.184.216.34']
  it('accepts a public https server', async () => {
    await expect(assertSafeMcpUrl('https://mcp.example.com/mcp', pub)).resolves.toBeInstanceOf(URL)
  })
  it('refuses http, localhost, credentials in the URL, private and metadata addresses', async () => {
    await expect(assertSafeMcpUrl('http://mcp.example.com/mcp', pub)).rejects.toThrow(/https/)
    await expect(assertSafeMcpUrl('https://localhost/mcp', pub)).rejects.toThrow(/public internet/)
    await expect(assertSafeMcpUrl('https://u:p@mcp.example.com/mcp', pub)).rejects.toThrow(/key box/)
    await expect(assertSafeMcpUrl('https://169.254.169.254/latest', pub)).rejects.toThrow(/public internet/)
    await expect(assertSafeMcpUrl('https://evil.example.com/mcp', async () => ['10.0.0.5'])).rejects.toThrow(/public internet/)
    await expect(assertSafeMcpUrl('https://evil.example.com/mcp', async () => ['93.184.216.34', '127.0.0.1'])).rejects.toThrow(/public internet/)
  })
  it('classifies addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1']) expect(isPrivateAddress(ip)).toBe(true)
    for (const ip of ['93.184.216.34', '1.1.1.1', '2606:4700::1111']) expect(isPrivateAddress(ip)).toBe(false)
  })
})

describe('Slack disconnect (connector-tokens.ts) — writes a status the table allows', () => {
  it('clearConnectorTokens marks the row revoked and clears the token (was "disconnected", rejected by the CHECK)', async () => {
    const { clearConnectorTokens } = await import('@/lib/integrations/connector-tokens')
    const ALLOWED = ['pending', 'authorising', 'connected', 'revoked', 'error', 'token_expired'] // pos_oauth_integrations_status_check, live 21 Dec 2026
    fake.db!.tables.pos_oauth_integrations = [{ id: 's1', business_id: A, integration_key: 'slack', status: 'connected', access_token_encrypted: 'xoxb-plain-token' }]
    await clearConnectorTokens(A, 'slack')
    const row = fake.db!.tables.pos_oauth_integrations[0]
    expect(ALLOWED).toContain(row.status)
    expect(row.status).toBe('revoked')
    expect(row.access_token_encrypted).toBeNull()
  })
})
