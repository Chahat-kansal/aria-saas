import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { signOAuthState } from '@/lib/integrations/signed-oauth-state';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) {
    return NextResponse.redirect(new URL('/login', req.url));
  }

  const businessId = req.nextUrl.searchParams.get('business_id');
  if (!businessId) {
    return NextResponse.json({ error: 'business_id required' }, { status: 400 });
  }

  const clientKey = process.env.TIKTOK_CLIENT_KEY;
  if (!clientKey) {
    return NextResponse.json({ error: 'TikTok not configured' }, { status: 500 });
  }

  // FIX-AUTHZ-SWEEP-1 (20 Dec 2026) — was an UNSIGNED base64 JSON {business_id,user_id} that the
  // callback never decoded (it treated `state` as a bare business_id, so this flow could not have
  // completed). Now: the caller must own the business, and the state is signed and bound to them.
  const { data: biz, error: bizErr } = await supabase.from('businesses')
    .select('id').eq('id', businessId).eq('user_id', user.id).limit(1).maybeSingle();
  if (bizErr) return NextResponse.json({ error: 'Could not verify business' }, { status: 500 });
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const state = signOAuthState(biz.id as string, user.id, 'social_tiktok');

  const redirectUri = process.env.NEXT_PUBLIC_SITE_URL
    ? process.env.NEXT_PUBLIC_SITE_URL + '/api/social/callback/tiktok'
    : 'https://www.ariaos.site/api/social/callback/tiktok';

  const scopes = ['user.info.basic', 'video.upload', 'video.publish'].join(',');

  const authUrl = new URL('https://www.tiktok.com/v2/auth/authorize/');
  authUrl.searchParams.set('client_key', clientKey);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', scopes);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('state', state);

  return NextResponse.redirect(authUrl.toString());
}
