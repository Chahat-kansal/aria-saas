import { supabaseAdmin } from '@/lib/supabase-admin'
import { disconnect, getSecret, putSecret } from '@/lib/connectors/vault'
import { SITE_KEY_PREFIX, siteKey, validateSiteConfig, type SiteConfig } from './guard'

/**
 * PARITY-14+15 P3 (L3, L4) — supplier websites the helper may use, one row each in
 * pos_oauth_integrations (integration_key `browser_site_<domain>`, config = the SiteConfig minus
 * secrets). The website PASSWORD goes ONLY into Supabase Vault (aria_connector_secret_put, kind
 * 'access') — never a column, never a response, never a log. The owner types it into the secure form on
 * the settings page; it is never asked for or accepted in chat.
 */
export interface SiteView extends Omit<SiteConfig, 'username'> { username_hint: string; has_password: boolean; status: string; updated_at: string | null }

function hint(u: string): string {
  const [a, b] = u.split('@')
  return b ? a.slice(0, 2) + '•••@' + b : u.slice(0, 2) + '•••'
}

export async function listSites(businessId: string): Promise<SiteView[]> {
  const { data, error } = await supabaseAdmin.from('pos_oauth_integrations').select('integration_key, status, config, vault_saved_at, updated_at')
    .eq('business_id', businessId).like('integration_key', SITE_KEY_PREFIX + '%')
  if (error) throw new Error('could not read supplier websites: ' + error.message)
  return ((data ?? []) as Array<{ integration_key: string; status: string; config: Record<string, unknown> | null; vault_saved_at: string | null; updated_at: string | null }>)
    .filter(r => r.status !== 'revoked')
    .map(r => {
      const c = (r.config ?? {}) as unknown as SiteConfig
      const { username, ...rest } = c
      return { ...rest, username_hint: hint(String(username ?? '')), has_password: !!r.vault_saved_at, status: r.status, updated_at: r.updated_at }
    })
}

export async function getSite(businessId: string, domain: string): Promise<SiteConfig | null> {
  const { data, error } = await supabaseAdmin.from('pos_oauth_integrations').select('status, config')
    .eq('business_id', businessId).eq('integration_key', siteKey(domain)).limit(1).maybeSingle()
  if (error) throw new Error('could not read the supplier website: ' + error.message)
  if (!data || data.status !== 'connected') return null
  const v = validateSiteConfig((data.config ?? {}) as Partial<SiteConfig>)
  return v.ok ? v.site : null
}

/** Save the site (and, when given, the password into Vault). Returns the safe view. */
export async function saveSite(businessId: string, input: Partial<SiteConfig>, password: string | null): Promise<SiteConfig> {
  const v = validateSiteConfig(input)
  if (!v.ok) throw new Error(v.error)
  const key = siteKey(v.site.domain)
  const now = new Date().toISOString()
  const { error } = await supabaseAdmin.from('pos_oauth_integrations').upsert({
    business_id: businessId, integration_key: key, status: 'connected', config: v.site as unknown as Record<string, unknown>,
    external_account_name: v.site.label, last_error: null, updated_at: now,
    access_token_encrypted: null, refresh_token_encrypted: null, auth_state_token: null, auth_state_expires_at: null,
  }, { onConflict: 'business_id,integration_key' })
  if (error) throw new Error('could not save the supplier website: ' + error.message)
  if (password) {
    await putSecret(businessId, key, 'access', password)
    const { error: vErr } = await supabaseAdmin.from('pos_oauth_integrations').update({ vault_saved_at: now }).eq('business_id', businessId).eq('integration_key', key)
    if (vErr) throw new Error('password saved, but the record was not updated: ' + vErr.message)
  }
  return v.site
}

export async function sitePassword(businessId: string, domain: string): Promise<string | null> {
  return getSecret(businessId, siteKey(domain), 'access')
}

/** Remove a site: its password is deleted from Vault, the row kept as 'revoked' (history). */
export async function removeSite(businessId: string, domain: string): Promise<void> {
  await disconnect(businessId, siteKey(domain))
}
