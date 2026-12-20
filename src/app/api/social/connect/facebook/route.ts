export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { signOAuthState } from '@/lib/integrations/signed-oauth-state';

async function _GET(req: Request) {
  const appId  = process.env.FACEBOOK_APP_ID;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? '';

  if (!appId) {
    return NextResponse.redirect(`${appUrl}/dashboard/social?error=Facebook+app+not+configured.+Add+FACEBOOK_APP_ID+to+Vercel+env+vars`);
  }

  const scope = ['pages_manage_posts','pages_read_engagement','instagram_basic','instagram_content_publish','pages_show_list'].join(',');
  const url = new URL('https://www.facebook.com/v19.0/dialog/oauth');
  url.searchParams.set('client_id', appId);
  url.searchParams.set('redirect_uri', `${appUrl}/api/social/callback/facebook`);
  url.searchParams.set('scope', scope);
  url.searchParams.set('response_type', 'code');
  // Pass return destination through OAuth state param
  const { searchParams } = new URL(req.url);
  const returnTo = searchParams.get('return_to') === 'onboarding' ? 'onboarding' : 'dashboard';
  // FIX-SECURITY-LEFTOVERS-1 (20 Dec 2026) — `state` used to be only the return path, so the
  // callback had no way to tell whether the signed-in user started this flow (OAuth CSRF: an
  // attacker's Facebook Page could be attached to a victim's business by sending them the callback
  // URL). Now the state is signed, bound to this user and the business the callback will write to,
  // and carries the return path inside the signed purpose ('social_facebook:<returnTo>').
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(`${appUrl}/login`);
  const { data: biz, error: bizErr } = await supabase.from('businesses').select('id')
    .eq('user_id', user.id).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
  if (bizErr) {
    console.error('[social/connect/facebook] business read failed:', bizErr.message);
    return NextResponse.redirect(`${appUrl}/dashboard/social?error=no_business`);
  }
  if (!biz) return NextResponse.redirect(`${appUrl}/dashboard/social?error=no_business`);
  url.searchParams.set('state', signOAuthState(biz.id as string, user.id, `social_facebook:${returnTo}`));

  return NextResponse.redirect(url.toString());
}

export const GET = withErrorCapture('social/connect/facebook', _GET)
