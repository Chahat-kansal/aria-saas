export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { tokensCanBeLocked, TOKEN_KEY_MISSING } from '@/lib/integrations/token-store'
import { verifyOAuthState } from '@/lib/integrations/signed-oauth-state'
import { encryptFieldSafe } from '@/lib/encryption'

async function _GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const code     = searchParams.get('code')
  const state    = searchParams.get('state') // signed (FIX-AUTHZ-SWEEP-1) — not a bare business_id
  const error    = searchParams.get('error')
  const appUrl   = process.env.NEXT_PUBLIC_APP_URL ?? ''

  if (error || !code || !state) {
    return NextResponse.redirect(`${appUrl}/dashboard/social?error=${error ?? 'oauth_failed'}`)
  }

  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.redirect(`${appUrl}/login`)

  // FIX-AUTHZ-SWEEP-1 (20 Dec 2026) — `state` used to be the bare business_id, so anyone could finish
  // the OAuth dance with their own account and send a signed-in owner this callback URL with
  // state=<owner's business_id> (OAuth CSRF): the owner's business got connected to the attacker's
  // account. The state is now signed and bound to the user who started the flow.
  const stateBusinessId = verifyOAuthState(state, 'meta', user.id)
  if (!stateBusinessId) {
    return NextResponse.redirect(`${appUrl}/dashboard/social?error=invalid_state`)
  }

  const { data: biz } = await supabase.from('businesses')
    .select('id, name').eq('id', stateBusinessId).eq('user_id', user.id).maybeSingle()
  if (!biz) {
    return NextResponse.redirect(`${appUrl}/dashboard/social?error=invalid_business`)
  }
  // With no key nothing may be saved, so nothing is exchanged.
  if (!tokensCanBeLocked()) return NextResponse.redirect(`${appUrl}/dashboard/social?error=${TOKEN_KEY_MISSING}`)

  try {
    // Exchange code for short-lived token
    const tokenRes = await fetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id:     process.env.INSTAGRAM_APP_ID ?? process.env.META_APP_ID ?? '',
        client_secret: process.env.INSTAGRAM_APP_SECRET ?? process.env.META_APP_SECRET ?? '',
        grant_type:    'authorization_code',
        redirect_uri:  `${appUrl}/api/integrations/instagram/callback`,
        code,
      }),
    })
    const tokenData = await tokenRes.json()
    if (!tokenData.access_token) {
      console.error('[instagram/callback] token exchange failed', tokenData)
      return NextResponse.redirect(`${appUrl}/dashboard/social?error=token_failed`)
    }

    // Upgrade to long-lived token (60 days)
    const longRes = await fetch(
      `https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${process.env.INSTAGRAM_APP_SECRET ?? process.env.META_APP_SECRET}&access_token=${tokenData.access_token}`
    )
    const longData = await longRes.json()
    const accessToken = longData.access_token ?? tokenData.access_token
    const expiresIn   = longData.expires_in ?? 3600

    // Fetch profile
    const profileRes = await fetch(
      `https://graph.instagram.com/v25.0/me?fields=id,username,account_type,followers_count,profile_picture_url&access_token=${accessToken}`
    )
    const profile = await profileRes.json()

    await supabase.from('social_connections').upsert({
      business_id:           biz.id,
      platform:              'instagram',
      platform_account_id:   profile.id,
      platform_account_name: profile.username,
      account_handle:        `@${profile.username}`,
      profile_picture:       profile.profile_picture_url ?? null,
      follower_count:        profile.followers_count ?? 0,
      // SECURITY-RESIDUE-FIX-1 PART 4 — encrypted per-business (see integrations/facebook/callback
      // for the identical treatment); reads dual-fallback via decryptFieldSafe.
      access_token:          encryptFieldSafe(accessToken, biz.id),
      token_expires_at:      new Date(Date.now() + expiresIn * 1000).toISOString(),
      is_active:             true,
      last_synced_at:        new Date().toISOString(),
    }, { onConflict: 'business_id,platform' })

    return NextResponse.redirect(`${appUrl}/dashboard/social?connected=instagram`)
  } catch (err: any) {
    console.error('[instagram/callback]', err)
    return NextResponse.redirect(`${appUrl}/dashboard/social?error=unexpected`)
  }
}

export const GET = withErrorCapture('integrations/instagram/callback', _GET)