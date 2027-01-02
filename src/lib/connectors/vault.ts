import { supabaseAdmin } from '@/lib/supabase-admin'
import { runLater } from '@/lib/db/run-later'
import { getConnectorTokens } from '@/lib/integrations/connector-tokens'
import { getSquareTokens } from '@/lib/integrations/square'
import { getSlackAccessToken } from '@/lib/integrations/slack'
import { connectorForIntegrationKey, type ConnectorDef } from './catalog'
import { openTokens } from '@/lib/integrations/token-store'
import { refreshTokens, type TokenSet } from './oauth'

/**
 * PARITY-11 P1 — THE CREDENTIALS VAULT (I6).
 *
 * Every NEW connector credential lives in Supabase Vault (ddl-pack 09, applied and verified live
 * 21 Dec 2026): pos_oauth_integrations holds only vault.secrets ids; the plaintext exists only inside
 * vault.decrypted_secrets and is reached through three SECURITY DEFINER functions executable by
 * service_role alone (aria_connector_secret_put / _get / _drop). Nothing here returns a token to a
 * route that answers the browser, and nothing here is handed to a model: the broker calls the
 * provider and returns only the provider's DATA (see ./broker.ts — the token is scrubbed from it).
 *
 * The *_encrypted columns (app-side AES, src/lib/encryption.ts) are still READ as a fallback, so the
 * connections Square and Slack already store there keep working (RULE 0); new code never writes them.
 */

export type SecretKind = 'access' | 'refresh' | 'extra'

/** Columns safe to read for the directory — never a credential, ciphertext or state token. */
export const SAFE_CONNECTION_COLUMNS = 'id, business_id, integration_key, status, token_expires_at, scopes, external_account_id, external_account_name, config, last_sync_at, last_error, created_at, updated_at, vault_saved_at'

export interface ConnectionRow {
  id: string
  business_id: string
  integration_key: string
  status: string
  token_expires_at: string | null
  scopes: string[] | null
  external_account_id: string | null
  external_account_name: string | null
  config: Record<string, unknown> | null
  last_sync_at: string | null
  last_error: string | null
  vault_saved_at: string | null
}

export async function putSecret(businessId: string, integrationKey: string, kind: SecretKind, secret: string): Promise<void> {
  const { error } = await supabaseAdmin.rpc('aria_connector_secret_put', {
    p_business_id: businessId, p_integration_key: integrationKey, p_kind: kind, p_secret: secret,
  })
  if (error) throw new Error('vault write failed: ' + error.message)
}

/**
 * M88 — every read of a secret leaves one line in the audit log: which connection, which kind, whether there was one. Never the secret, its length or a hash.
 * Written beside the read, so the call is not slower and never fails because of it; a line that could not be written is said in the server log.
 */
function noteRead(businessId: string, integrationKey: string, kind: SecretKind, found: 'yes' | 'none' | 'failed'): void {
  runLater(supabaseAdmin.from('audit_logs').insert({ business_id: businessId, user_id: null, action: 'secret.read', resource_type: 'connector_secret', resource_id: null, metadata: { connection: integrationKey, kind, found } }), 'audit_logs secret.read')
}

export async function getSecret(businessId: string, integrationKey: string, kind: SecretKind): Promise<string | null> {
  const { data, error } = await supabaseAdmin.rpc('aria_connector_secret_get', {
    p_business_id: businessId, p_integration_key: integrationKey, p_kind: kind,
  })
  const secret = typeof data === 'string' && data.length > 0 ? data : null
  noteRead(businessId, integrationKey, kind, error ? 'failed' : secret ? 'yes' : 'none')
  if (error) throw new Error('vault read failed: ' + error.message)
  return secret
}

/** All of one business's connection rows (safe columns only). */
export async function listConnections(businessId: string): Promise<ConnectionRow[]> {
  const { data, error } = await supabaseAdmin.from('pos_oauth_integrations')
    .select(SAFE_CONNECTION_COLUMNS).eq('business_id', businessId)
  if (error) throw new Error('could not read connections: ' + error.message)
  return (data ?? []) as unknown as ConnectionRow[]
}

export async function getConnection(businessId: string, integrationKey: string): Promise<ConnectionRow | null> {
  const { data, error } = await supabaseAdmin.from('pos_oauth_integrations')
    .select(SAFE_CONNECTION_COLUMNS).eq('business_id', businessId).eq('integration_key', integrationKey).limit(1).maybeSingle()
  if (error) throw new Error('could not read connection: ' + error.message)
  return (data as unknown as ConnectionRow | null) ?? null
}

/**
 * Store a freshly authorised connection: the row (no secrets) first, then each secret into Vault.
 * `config` is MERGED into what was there, so an owner's per-tool permissions survive a reconnect.
 */
export async function saveConnection(businessId: string, integrationKey: string, t: {
  tokens: TokenSet | { access_token: string; refresh_token?: string | null; expires_at?: string | null; scope?: string | null }
  account?: { id: string | null; name: string | null; config?: Record<string, unknown> }
  scopes?: string[]
  config?: Record<string, unknown>
}): Promise<void> {
  const existing = await getConnection(businessId, integrationKey)
  const now = new Date().toISOString()
  const config = { ...(existing?.config ?? {}), ...(t.account?.config ?? {}), ...(t.config ?? {}) }
  const row = {
    business_id: businessId, integration_key: integrationKey, status: 'connected',
    token_expires_at: t.tokens.expires_at ?? null,
    scopes: t.scopes ?? (t.tokens.scope ? t.tokens.scope.split(/[\s,]+/).filter(Boolean) : null),
    external_account_id: t.account?.id ?? null,
    external_account_name: t.account?.name ?? null,
    config, last_error: null, last_sync_at: now, updated_at: now,
    // Never a credential in a plain or app-encrypted column for a vault connector.
    access_token_encrypted: null, refresh_token_encrypted: null, auth_state_token: null, auth_state_expires_at: null,
  }
  const { error } = await supabaseAdmin.from('pos_oauth_integrations').upsert(row, { onConflict: 'business_id,integration_key' })
  if (error) throw new Error('could not save connection: ' + error.message)
  // A custom MCP server may have no key at all: then nothing is written to Vault.
  if (t.tokens.access_token) await putSecret(businessId, integrationKey, 'access', t.tokens.access_token)
  if (t.tokens.refresh_token) await putSecret(businessId, integrationKey, 'refresh', t.tokens.refresh_token)
}

/** Merge keys into a connection's config (permissions, chosen tools). Never touches secrets. */
export async function patchConnectionConfig(businessId: string, integrationKey: string, patch: Record<string, unknown>): Promise<Record<string, unknown>> {
  const existing = await getConnection(businessId, integrationKey)
  if (!existing) throw new Error('not connected')
  const config = { ...(existing.config ?? {}), ...patch }
  const { error } = await supabaseAdmin.from('pos_oauth_integrations')
    .update({ config, updated_at: new Date().toISOString() })
    .eq('business_id', businessId).eq('integration_key', integrationKey)
  if (error) throw new Error('could not save settings: ' + error.message)
  return config
}

/**
 * Disconnect: secrets deleted from Vault, any app-encrypted copy cleared, row kept as 'revoked' (its
 * history and the owner's permission choices stay). 'revoked' is in the table's status CHECK;
 * 'disconnected' is NOT (see the run log — connector-tokens.ts clearConnectorTokens).
 */
export async function disconnect(businessId: string, integrationKey: string): Promise<{ secretsDeleted: number }> {
  const { data, error } = await supabaseAdmin.rpc('aria_connector_secret_drop', { p_business_id: businessId, p_integration_key: integrationKey })
  if (error) throw new Error('vault delete failed: ' + error.message)
  const { error: upErr } = await supabaseAdmin.from('pos_oauth_integrations').update({
    status: 'revoked', access_token_encrypted: null, refresh_token_encrypted: null, token_expires_at: null,
    updated_at: new Date().toISOString(),
  }).eq('business_id', businessId).eq('integration_key', integrationKey)
  if (upErr) throw new Error('could not mark disconnected: ' + upErr.message)
  return { secretsDeleted: Number(data) || 0 }
}

export interface ResolvedCredential {
  accessToken: string
  /** Non-secret per-connection context (tenant id, store url, MCP url, …). */
  context: Record<string, unknown>
}

const REFRESH_MARGIN_MS = 120_000

/**
 * The ONE place a connector credential is resolved for a call. Vault first, the legacy encrypted
 * columns second, then the stores of the three connectors that already had their own (Square, Slack,
 * Shopify). Refreshes an OAuth token that is about to expire and writes the new pair back to Vault.
 * Returns null when this business has no usable connection — scoped by business_id at every step,
 * so one business can never resolve another's credential.
 */
export async function resolveCredential(businessId: string, integrationKey: string, opts: { fetchImpl?: typeof fetch } = {}): Promise<ResolvedCredential | null> {
  const def: ConnectorDef | undefined = connectorForIntegrationKey(integrationKey)
  if (!def) return null

  if (def.connect.kind === 'existing') {
    if (def.connect.tokenSource === 'square') {
      const t = await getSquareTokens(businessId)
      return t?.access_token && t.status === 'connected' ? { accessToken: t.access_token, context: { location_id: t.location_id } } : null
    }
    if (def.connect.tokenSource === 'slack') {
      const tok = await getSlackAccessToken(businessId)
      return tok ? { accessToken: tok, context: {} } : null
    }
    const { data, error } = await supabaseAdmin.from('shopify_connections').select('store_url, access_token').eq('business_id', businessId).limit(1).maybeSingle()
    if (error) throw new Error('could not read Shopify connection: ' + error.message)
    if (!data?.access_token) return null
    const { access_token } = await openTokens('shopify_connections', { business_id: businessId }, businessId, { access_token: data.access_token })
    return access_token ? { accessToken: access_token, context: { store_url: String(data.store_url ?? '') } } : null
  }

  const row = await getConnection(businessId, integrationKey)
  if (!row || row.status !== 'connected') return null
  const context: Record<string, unknown> = { ...(row.config ?? {}), external_account_id: row.external_account_id }

  let access = await getSecret(businessId, integrationKey, 'access')
  if (!access) {
    const legacy = await getConnectorTokens(businessId, integrationKey)
    access = legacy?.access_token ?? null
  }
  if (def.connect.kind === 'custom_mcp') return { accessToken: access ?? '', context }
  if (!access) return null

  const exp = row.token_expires_at ? Date.parse(row.token_expires_at) : NaN
  if (Number.isFinite(exp) && exp - Date.now() < REFRESH_MARGIN_MS) {
    const refresh = await getSecret(businessId, integrationKey, 'refresh')
    if (!refresh) return null
    try {
      const fresh = await refreshTokens(def, refresh, opts.fetchImpl)
      await putSecret(businessId, integrationKey, 'access', fresh.access_token)
      if (fresh.refresh_token && fresh.refresh_token !== refresh) await putSecret(businessId, integrationKey, 'refresh', fresh.refresh_token)
      const { error } = await supabaseAdmin.from('pos_oauth_integrations')
        .update({ token_expires_at: fresh.expires_at, last_error: null, updated_at: new Date().toISOString() })
        .eq('business_id', businessId).eq('integration_key', integrationKey)
      if (error) console.error('[connectors] expiry update failed:', error.message)
      access = fresh.access_token
    } catch (e) {
      const { error } = await supabaseAdmin.from('pos_oauth_integrations')
        .update({ status: 'token_expired', last_error: 'Sign-in expired — reconnect', updated_at: new Date().toISOString() })
        .eq('business_id', businessId).eq('integration_key', integrationKey)
      if (error) console.error('[connectors] status update failed:', error.message)
      console.error('[connectors] refresh failed:', (e as Error).message)
      return null
    }
  }
  return { accessToken: access, context }
}
