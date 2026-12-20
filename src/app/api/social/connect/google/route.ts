export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { signOAuthState } from '@/lib/integrations/signed-oauth-state';

async function _GET() {
  const clientId = process.env.GOOGLE_BUSINESS_CLIENT_ID;
  const appUrl   = process.env.NEXT_PUBLIC_APP_URL ?? '';

  if (!clientId) {
    return NextResponse.redirect(`${appUrl}/dashboard/social?error=Google+Business+not+configured.+Add+GOOGLE_BUSINESS_CLIENT_ID+to+Vercel+env+vars`);
  }

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', `${appUrl}/api/social/callback/google`);
  url.searchParams.set('scope', 'https://www.googleapis.com/auth/business.manage');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  // FIX-SECURITY-LEFTOVERS-1 (20 Dec 2026) — this flow sent no `state` at all, so the callback could
  // not tell whether the signed-in user started it (OAuth CSRF: an attacker's Google account could be
  // attached to a victim's business). Now a signed state bound to this user and business.
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(`${appUrl}/login`);
  const { data: biz, error: bizErr } = await supabase.from('businesses').select('id')
    .eq('user_id', user.id).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
  if (bizErr) {
    console.error('[social/connect/google] business read failed:', bizErr.message);
    return NextResponse.redirect(`${appUrl}/dashboard/social?error=no_business`);
  }
  if (!biz) return NextResponse.redirect(`${appUrl}/dashboard/social?error=no_business`);
  url.searchParams.set('state', signOAuthState(biz.id as string, user.id, 'social_callback_google'));

  return NextResponse.redirect(url.toString());
}

export const GET = withErrorCapture('social/connect/google', _GET)
