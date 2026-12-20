import { oauthRedirectUri } from '@/lib/integrations/oauth-redirect-uri'
import type { ConnectorDef, OAuthProvider } from './catalog'

/**
 * PARITY-11 P1 — OAuth for the vault-backed connectors (Google ×3, Microsoft, Xero, MYOB).
 *
 * One callback for all of them (/api/connectors/callback); the `state` is the HMAC-signed state from
 * src/lib/integrations/signed-oauth-state.ts with purpose `connector:<key>`, so it binds business +
 * initiating user + connector + 15-minute expiry. Nothing here touches the database: callers store
 * what comes back through ./vault.ts. Client secrets are read from env at call time and never leave
 * the server.
 */

export const CONNECTOR_CALLBACK_PATH = '/api/connectors/callback'

export interface TokenSet {
  access_token: string
  refresh_token: string | null
  expires_at: string | null
  scope: string | null
}

interface ProviderCfg {
  authorize: string
  token: string
  idEnv: string
  secretEnv: string
  /** Extra authorize params. */
  extra?: Record<string, string>
  /** Token endpoint wants client credentials in a Basic header rather than the body. */
  basicAuth?: boolean
  scopeSep?: string
}

const PROVIDERS: Record<OAuthProvider, ProviderCfg> = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
    idEnv: 'GOOGLE_CLIENT_ID', secretEnv: 'GOOGLE_CLIENT_SECRET',
    // offline + consent → a refresh token every time, so a reconnect after revoke still works.
    extra: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
  },
  microsoft: {
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    idEnv: 'MICROSOFT_CLIENT_ID', secretEnv: 'MICROSOFT_CLIENT_SECRET', extra: { response_mode: 'query' },
  },
  xero: {
    authorize: 'https://login.xero.com/identity/connect/authorize', token: 'https://identity.xero.com/connect/token',
    idEnv: 'XERO_CLIENT_ID', secretEnv: 'XERO_CLIENT_SECRET', basicAuth: true,
  },
  myob: {
    authorize: 'https://secure.myob.com/oauth2/account/authorize/', token: 'https://secure.myob.com/oauth2/v1/authorize/',
    idEnv: 'MYOB_CLIENT_ID', secretEnv: 'MYOB_CLIENT_SECRET',
  },
}

export function providerClientId(p: OAuthProvider, env: Record<string, string | undefined> = process.env): string | null {
  return env[PROVIDERS[p].idEnv] || null
}

/** The authorize URL the owner's browser goes to. Throws if the app credentials are not configured. */
export function buildAuthorizeUrl(def: ConnectorDef, state: string, env: Record<string, string | undefined> = process.env): string {
  if (def.connect.kind !== 'oauth') throw new Error('not an oauth connector')
  const cfg = PROVIDERS[def.connect.provider]
  const clientId = env[cfg.idEnv]
  if (!clientId || !env[cfg.secretEnv]) throw new Error(`${def.name} needs setup`)
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: oauthRedirectUri(CONNECTOR_CALLBACK_PATH, env),
    scope: def.connect.scopes.join(cfg.scopeSep ?? ' '),
    state,
    ...(cfg.extra ?? {}),
  })
  return `${cfg.authorize}?${params.toString()}`
}

function toTokenSet(j: Record<string, unknown>, priorRefresh: string | null): TokenSet {
  const access = typeof j.access_token === 'string' ? j.access_token : ''
  if (!access) throw new Error('provider returned no access token')
  const exp = Number(j.expires_in)
  return {
    access_token: access,
    // Google omits refresh_token on refresh responses: keep the one we had.
    refresh_token: typeof j.refresh_token === 'string' && j.refresh_token ? j.refresh_token : priorRefresh,
    expires_at: Number.isFinite(exp) && exp > 0 ? new Date(Date.now() + exp * 1000).toISOString() : null,
    scope: typeof j.scope === 'string' ? j.scope : null,
  }
}

async function tokenRequest(p: OAuthProvider, form: Record<string, string>, fetchImpl: typeof fetch, env: Record<string, string | undefined>): Promise<Record<string, unknown>> {
  const cfg = PROVIDERS[p]
  const id = env[cfg.idEnv], secret = env[cfg.secretEnv]
  if (!id || !secret) throw new Error('connector needs setup')
  const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }
  const body = new URLSearchParams(form)
  if (cfg.basicAuth) headers.Authorization = 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64')
  else { body.set('client_id', id); body.set('client_secret', secret) }
  const res = await fetchImpl(cfg.token, { method: 'POST', headers, body })
  const j = await res.json().catch(() => ({})) as Record<string, unknown>
  // The provider's error text can echo request fields; only its error code is surfaced.
  if (!res.ok) throw new Error(`token request failed (${res.status}${typeof j.error === 'string' ? ': ' + j.error : ''})`)
  return j
}

export async function exchangeCode(def: ConnectorDef, code: string, fetchImpl: typeof fetch = fetch, env: Record<string, string | undefined> = process.env): Promise<TokenSet> {
  if (def.connect.kind !== 'oauth') throw new Error('not an oauth connector')
  const j = await tokenRequest(def.connect.provider, {
    grant_type: 'authorization_code', code, redirect_uri: oauthRedirectUri(CONNECTOR_CALLBACK_PATH, env),
  }, fetchImpl, env)
  return toTokenSet(j, null)
}

export async function refreshTokens(def: ConnectorDef, refreshToken: string, fetchImpl: typeof fetch = fetch, env: Record<string, string | undefined> = process.env): Promise<TokenSet> {
  if (def.connect.kind !== 'oauth') throw new Error('not an oauth connector')
  const form: Record<string, string> = { grant_type: 'refresh_token', refresh_token: refreshToken }
  if (def.connect.provider === 'microsoft') form.scope = def.connect.scopes.join(' ')
  const j = await tokenRequest(def.connect.provider, form, fetchImpl, env)
  return toTokenSet(j, refreshToken)
}

/** Who/what was connected, for the card ("Connected as cafe@…"). Best-effort; never fatal. */
export async function describeAccount(def: ConnectorDef, accessToken: string, fetchImpl: typeof fetch = fetch): Promise<{ id: string | null; name: string | null; config?: Record<string, unknown> }> {
  if (def.connect.kind !== 'oauth') return { id: null, name: null }
  const auth = { Authorization: `Bearer ${accessToken}` }
  try {
    switch (def.connect.provider) {
      case 'google': {
        const r = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', { headers: auth })
        const j = await r.json() as { sub?: string; email?: string }
        return { id: j.sub ?? null, name: j.email ?? null }
      }
      case 'microsoft': {
        const r = await fetchImpl('https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName', { headers: auth })
        const j = await r.json() as { id?: string; mail?: string; userPrincipalName?: string }
        return { id: j.id ?? null, name: j.mail ?? j.userPrincipalName ?? null }
      }
      case 'xero': {
        const r = await fetchImpl('https://api.xero.com/connections', { headers: auth })
        const j = await r.json() as Array<{ tenantId: string; tenantName: string }>
        const t = Array.isArray(j) ? j[0] : null
        return { id: t?.tenantId ?? null, name: t?.tenantName ?? null, config: t ? { tenant_id: t.tenantId } : undefined }
      }
      case 'myob': {
        const r = await fetchImpl('https://api.myob.com/accountright/', { headers: { ...auth, 'x-myobapi-key': process.env.MYOB_CLIENT_ID ?? '', 'x-myobapi-version': 'v2' } })
        const j = await r.json() as Array<{ Id: string; Name: string; Uri: string }>
        const f = Array.isArray(j) ? j[0] : null
        return { id: f?.Id ?? null, name: f?.Name ?? null, config: f ? { company_file_uri: f.Uri } : undefined }
      }
    }
  } catch (e) {
    console.error('[connectors] describeAccount failed (non-fatal):', (e as Error).message)
  }
  return { id: null, name: null }
}
