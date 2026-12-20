export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { verifyOAuthState } from '@/lib/integrations/signed-oauth-state'
import { verifyBusinessAccess } from '@/lib/auth/verify-business-access'
import { oauthRedirectOrigin } from '@/lib/integrations/oauth-redirect-uri'
import { CONNECTORS } from '@/lib/connectors/catalog'
import { describeAccount, exchangeCode } from '@/lib/connectors/oauth'
import { saveConnection } from '@/lib/connectors/vault'

/**
 * PARITY-11 P1 — the ONE OAuth callback for vault connectors (Google ×3, Microsoft, Xero, MYOB).
 * The state is HMAC-signed (signed-oauth-state.ts) for (business, user, `connector:<key>`), so it is
 * refused unless the CURRENT session is the user who started this exact connect, within 15 minutes,
 * and that user still has access to the business. Tokens go straight into Vault; the browser is
 * redirected back with only `connected=<key>` or a short error code.
 */
export async function GET(req: Request) {
  const back = (q: string) => NextResponse.redirect(`${oauthRedirectOrigin()}/dashboard/settings/connections?${q}`)
  const sp = new URL(req.url).searchParams
  const code = sp.get('code'), state = sp.get('state')
  if (sp.get('error')) return back('error=declined')
  if (!code || !state) return back('error=missing_params')

  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return back('error=signed_out')

  let found: { def: (typeof CONNECTORS)[number]; businessId: string } | null = null
  for (const def of CONNECTORS) {
    if (def.connect.kind !== 'oauth') continue
    const businessId = verifyOAuthState(state, 'connector:' + def.key, user.id)
    if (businessId) { found = { def, businessId }; break }
  }
  if (!found) return back('error=invalid_state')
  if (await verifyBusinessAccess(user.id, found.businessId)) return back('error=invalid_state')

  try {
    const tokens = await exchangeCode(found.def, code)
    const account = await describeAccount(found.def, tokens.access_token)
    await saveConnection(found.businessId, found.def.integrationKey, { tokens, account })
  } catch (e) {
    console.error('[connectors/callback]', found.def.key, (e as Error).message)
    return back(`error=connect_failed&key=${encodeURIComponent(found.def.key)}`)
  }
  return back(`connected=${encodeURIComponent(found.def.key)}`)
}
