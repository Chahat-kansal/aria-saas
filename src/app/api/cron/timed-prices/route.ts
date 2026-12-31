export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

import { applyDuePrices } from '@/lib/pos/due-prices';
import { runTryOuts } from '@/lib/tryout/store';
import { NextResponse } from 'next/server';
import { verifyCronAuth } from '@/lib/auth/cron';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { withErrorCapture } from '@/lib/api/with-error-capture';

// POS-1 — every 5 minutes (vercel.json), on each venue's own clock. See lib/pos/due-prices.ts.
async function _GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const r = await applyDuePrices(supabaseAdmin);
  // TRY-OUT — an item's two weeks begin and end here too. After the prices above, and it never touches an item they do.
  const tryOuts = await runTryOuts();
  r.errors.push(...tryOuts.errors);
  // A price that could not be changed is a customer charged the wrong one: the run says it failed.
  return NextResponse.json({ ok: r.errors.length === 0, ...r, tryOuts }, { status: r.errors.length ? 500 : 200 });
}

export const GET = withErrorCapture('cron/timed-prices', _GET);
