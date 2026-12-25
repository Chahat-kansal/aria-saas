export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { readUserSessions } from '@/lib/security/sessions-load'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isRpcMissing, sightingsToView, type SightingRow } from '@/lib/security/sessions'
import { buildSecurityChecks, overallStatus, type SecurityFacts } from '@/lib/security/security-check'
import { readCapabilitySettings } from '@/lib/aria/capabilities'
import { connectorForIntegrationKey } from '@/lib/connectors/catalog'

/**
 * PARITY-14+15 P2 (P7) — GET /api/aria/security-check. Read-only: reuses the auth/audit tables the
 * devices page and activity log already read. Touches no auth behaviour. Each fact that cannot be read
 * is null → its check renders "unknown".
 */
async function _GET(_req: Request, _ctx: unknown, { businessId, userId }: BusinessContext) {
  const since90 = new Date(Date.now() - 90 * 86_400_000).toISOString()
  const since30 = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const nowIso = new Date().toISOString()

  const [mfa, sessions, sightings, team, apps, shares, exportsRes, caps] = await Promise.all([
    supabaseAdmin.auth.admin.mfa.listFactors({ userId }).catch(e => ({ data: null, error: e as Error })),
    readUserSessions(userId),
    supabaseAdmin.from('audit_logs').select('created_at, metadata, ip_address').eq('user_id', userId).eq('action', 'auth.session_seen').gte('created_at', since90).order('created_at', { ascending: false }).limit(500),
    supabaseAdmin.from('pos_users').select('role').eq('business_id', businessId).eq('is_active', true).not('auth_user_id', 'is', null),
    supabaseAdmin.from('pos_oauth_integrations').select('integration_key, status, external_account_name').eq('business_id', businessId).in('status', ['connected', 'token_expired', 'error']),
    supabaseAdmin.from('aria_shares').select('id', { count: 'exact', head: true }).eq('business_id', businessId).is('revoked_at', null).gt('expires_at', nowIso),
    supabaseAdmin.from('audit_logs').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('action', 'data.exported').gte('created_at', since30),
    readCapabilitySettings(businessId),
  ])

  const factors = (mfa as { data: { factors?: Array<{ status: string }> } | null; error: unknown }).data?.factors
  const sightingViews = sightings.error ? null : sightingsToView((sightings.data ?? []) as SightingRow[])
  const facts: SecurityFacts = {
    mfaVerifiedFactors: (mfa as { error: unknown }).error || !factors ? null : factors.filter(f => f.status === 'verified').length,
    devices: !sessions.error
      ? { count: ((sessions.data ?? []) as unknown[]).length, source: 'sessions' }
      : isRpcMissing(sessions.error) && sightingViews ? { count: sightingViews.length, source: 'sightings' } : null,
    recentSignIns: sightingViews ? sightingViews.slice(0, 5).map(v => ({ device: v.device, location: v.location, when: v.last_active, current: v.current })) : null,
    team: team.error ? null : (team.data ?? []) as Array<{ role: string }>,
    connectedApps: apps.error ? null : ((apps.data ?? []) as Array<{ integration_key: string; status: string }>).map(a => ({ name: connectorForIntegrationKey(a.integration_key)?.name ?? a.integration_key.replace(/^conn_|^mcp_custom_/, ''), status: a.status })),
    liveShareLinks: shares.error ? null : shares.count ?? 0,
    recentExports30d: exportsRes.error ? null : exportsRes.count ?? 0,
    capabilities: caps.readable ? caps.capabilities : null,
  }
  const checks = buildSecurityChecks(facts)
  return NextResponse.json({ overall: overallStatus(checks), checks, recent_sign_ins: facts.recentSignIns }, { headers: { 'Cache-Control': 'private, no-store' } })
}

export const GET = withBusinessContext('aria/security-check', _GET)
