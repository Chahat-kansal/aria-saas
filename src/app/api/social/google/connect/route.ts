export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { signOAuthState } from '@/lib/integrations/signed-oauth-state'

const SCOPES = [
  'https://www.googleapis.com/auth/business.manage',
  'openid',
  'email',
  'profile',
].join(' ')

async function _GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const business_id = searchParams.get('business_id')
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const clientId = process.env.GOOGLE_CLIENT_ID ?? process.env.GOOGLE_BUSINESS_CLIENT_ID
  const appUrl   = process.env.NEXT_PUBLIC_APP_URL ?? ''

  // FIX-AUTHZ-SWEEP-1 (20 Dec 2026) — this route had no session check and sent the bare business_id
  // as OAuth `state` (OAuth CSRF on the callback). Now: signed-in owner of the business only, and a
  // signed state bound to this user that the callback verifies.
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.redirect(`${appUrl}/login`)
  const { data: biz, error: bizErr } = await supabase.from('businesses')
    .select('id').eq('id', business_id).eq('user_id', user.id).limit(1).maybeSingle()
  if (bizErr) return NextResponse.json({ error: 'Could not verify business' }, { status: 500 })
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  if (!clientId) {
    return NextResponse.redirect(
      `${appUrl}/dashboard/social?error=${encodeURIComponent('Google OAuth not configured. Add GOOGLE_CLIENT_ID to Vercel env vars.')}`
    )
  }

  const params = new URLSearchParams({
    client_id:     clientId,
    redirect_uri:  `${appUrl}/api/social/google/callback`,
    response_type: 'code',
    scope:         SCOPES,
    access_type:   'offline',
    prompt:        'consent',
    state:         signOAuthState(biz.id as string, user.id, 'social_google'),
  })

  return NextResponse.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  )
}

export const GET = withErrorCapture('social/google/connect', _GET)