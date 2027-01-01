export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { sealNewToken, tokensCanBeLocked, TOKEN_KEY_MISSING } from '@/lib/integrations/token-store'
import { verifyOAuthState } from '@/lib/integrations/signed-oauth-state'
import { oauthRedirectUri, TIKTOK_CALLBACK_PATH } from '@/lib/integrations/oauth-redirect-uri'

async function _GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const code = searchParams.get('code')
  const state = searchParams.get('state') // signed (FIX-AUTHZ-SWEEP-1) — not a bare business_id
  const error = searchParams.get('error')
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? ''

  if (error || !code || !state) {
    return NextResponse.redirect(appUrl + '/dashboard/social?error=' + encodeURIComponent(error ?? 'missing_code'))
  }

  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.redirect(appUrl + '/dashboard/social?error=not_authenticated')

  // FIX-AUTHZ-SWEEP-1 (20 Dec 2026) — bind the callback to the user who started the flow (OAuth CSRF)
  // and to a business they own, before the code is exchanged.
  const stateBusinessId = verifyOAuthState(state, 'social_tiktok', user.id)
  if (!stateBusinessId) return NextResponse.redirect(appUrl + '/dashboard/social?error=invalid_state')
  const { data: ownedBiz, error: ownErr } = await supabase.from('businesses')
    .select('id').eq('id', stateBusinessId).eq('user_id', user.id).limit(1).maybeSingle()
  if (ownErr) {
    console.error('[social/callback/tiktok] ownership read failed:', ownErr.message)
    return NextResponse.redirect(appUrl + '/dashboard/social?error=invalid_business')
  }
  if (!ownedBiz) return NextResponse.redirect(appUrl + '/dashboard/social?error=invalid_business')
  // With no key nothing may be saved, so nothing is exchanged.
  if (!tokensCanBeLocked()) return NextResponse.redirect(`${appUrl}/dashboard/social?error=${TOKEN_KEY_MISSING}`)

  try {
    const tokenRes = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: process.env.TIKTOK_CLIENT_KEY ?? '',
        client_secret: process.env.TIKTOK_CLIENT_SECRET ?? '',
        code,
        grant_type: 'authorization_code',
        // FIX-SECURITY-LEFTOVERS-1 — the SAME value social/connect/tiktok sent to the authorize step.
        redirect_uri: oauthRedirectUri(TIKTOK_CALLBACK_PATH),
      }),
    })
    const tokenData = await tokenRes.json()
    if (tokenData.error) throw new Error(tokenData.error_description)

    const { access_token, open_id, expires_in } = tokenData.data

    const userRes = await fetch('https://open.tiktokapis.com/v2/user/info/?fields=display_name,avatar_url', {
      headers: { Authorization: 'Bearer ' + access_token },
    })
    const userData = await userRes.json()
    const displayName = userData.data?.user?.display_name ?? 'TikTok Account'

    const expiresAt = new Date(Date.now() + (expires_in * 1000)).toISOString()

    // BROKEN-WRITES-1 (B23) — PARKED: social_connections allows instagram | facebook | google_business, so a
    // TikTok connection is refused (ddl-pack/16_broken_writes_1.sql). Until that is applied, say so.
    const { error: connErr } = await supabase.from('social_connections').upsert({
      business_id: ownedBiz.id,
      platform: 'tiktok',
      platform_account_id: open_id,
      platform_account_name: displayName,
      access_token: sealNewToken(access_token, ownedBiz.id),
      token_expires_at: expiresAt,
      is_active: true,
    }, { onConflict: 'business_id,platform' })
    if (connErr) {
      console.error('[social/tiktok] connection not saved:', connErr.message)
      return NextResponse.redirect(appUrl + '/dashboard/social?error=' + encodeURIComponent('TikTok signed in, but the connection could not be saved yet.'))
    }

    return NextResponse.redirect(appUrl + '/dashboard/social?connected=tiktok')
  } catch (e: any) {
    return NextResponse.redirect(appUrl + '/dashboard/social?error=' + encodeURIComponent(e.message))
  }
}

export const GET = withErrorCapture('social/callback/tiktok', _GET)
