export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

import { upsertByKey } from '@/lib/db/upsert-by-key'
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { withErrorCapture } from '@/lib/api/with-error-capture';
import { listAccounts } from '@/lib/integrations/basiq';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { verifyBusinessAccess } from '@/lib/auth/verify-business-access';
import { ACCOUNTS_OWNER_ONLY, isShopOwner } from '@/lib/access/membership'

async function syncForBusiness(businessId: string, basiqUserId: string) {
  const accounts = await listAccounts(basiqUserId);
  // bank_accounts has no unique index on basiq_account_id, so an upsert on it is refused.
  const { error: accErr } = await upsertByKey(supabaseAdmin, 'bank_accounts', accounts.map(a => ({
      business_id: businessId,
      basiq_account_id: a.id,
      account_name: a.name,
      account_type: a.class?.type ?? null,
      institution_name: a.institution,
      balance: Number(a.balance ?? 0),
      available_balance: Number(a.availableFunds ?? 0),
      currency: a.currency ?? 'AUD',
      last_synced_at: new Date().toISOString(),
      is_active: true,
  })), { key: ['business_id', 'basiq_account_id'] });
  if (accErr) throw new Error('bank accounts were not saved: ' + accErr.message);
  const { error: flagErr } = await supabaseAdmin.from('businesses').update({
    basiq_connected: true,
    basiq_connected_at: new Date().toISOString(),
  }).eq('id', businessId);
  if (flagErr) throw new Error('bank connection was not saved: ' + flagErr.message);
}

// Basiq calls this with ?business_id=… (redirect_uri set in Basiq dashboard).
// NOTE: ?userId= is now IGNORED — see SEC-BASIQ-1 below. Still outstanding: real OAuth state
// (issueOAuthState/redeemOAuthState), which needs the Basiq Dashboard -> Customise UI redirect
// changed to ...?state={state} and therefore cannot ship from code alone. The exfiltration path is
// closed by the ownership check regardless; state adds CSRF-binding on top.
async function _GET(req: Request) {
  const url = new URL(req.url);
  const businessId = url.searchParams.get('business_id') ?? url.searchParams.get('state');
  if (!businessId) return NextResponse.redirect(new URL('/dashboard/integrations?bank=missing_business', req.url));

  // SEC-BASIQ-1 — this callback previously trusted BOTH ids from the query string and had no
  // authentication at all. Because `userId` was also taken from the URL, a crafted link synced
  // ANOTHER Basiq user's real bank accounts — names, institutions, balances — into a business the
  // attacker controls, where the dashboard then renders them. That is data EXFILTRATION, not just
  // pollution, which is why the session check below is not optional.
  //
  // Basiq redirects the owner's own browser here, so the session cookie is present on every
  // legitimate arrival: require it, confirm the session actually owns this business, and take
  // basiq_user_id from the businesses row so the URL can no longer name whose accounts get pulled.
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL('/login?next=/dashboard/integrations', req.url));

  const denied = await verifyBusinessAccess(user.id, businessId);   // non-null == DENIED
  if (denied) return NextResponse.redirect(new URL('/dashboard/integrations?bank=forbidden', req.url));
  if (!(await isShopOwner(user.id, businessId))) return NextResponse.redirect(new URL(ACCOUNTS_OWNER_ONLY, req.url));

  // NEVER from the query string.
  const { data: biz } = await supabaseAdmin.from('businesses')
    .select('basiq_user_id').eq('id', businessId).maybeSingle();
  const basiqUserId = (biz?.basiq_user_id as string | null) ?? null;
  if (!basiqUserId) return NextResponse.redirect(new URL('/dashboard/integrations?bank=no_basiq_user', req.url));

  try {
    await syncForBusiness(businessId, basiqUserId);
    return NextResponse.redirect(new URL('/dashboard/integrations?bank=connected', req.url));
  } catch (e) {
    console.error('[basiq/callback] sync failed:', (e as Error).message);
    return NextResponse.redirect(new URL('/dashboard/integrations?bank=sync_failed', req.url));
  }
}

export const GET = withErrorCapture('integrations/basiq/callback', _GET);
