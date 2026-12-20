export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import * as Sentry from '@sentry/nextjs';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { requireSection } from '@/lib/billing/enforce'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  try {
    const supabase = createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const qp = validateQuery(req, RouteQuery)
    if ('error' in qp) return qp.error
    const searchParams = qp.params
    const business_id = searchParams.get('business_id');
    if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

    const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single();
    if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    // SS-RECONCILE — was requireFeature(business_id, 'custom_features') (pro-only). Custom
    // features' nav item lives in the 'Overview' section, which is starter+ (universal) in the
    // confirmed plan matrix — this loosens from pro to starter, never re-tightens (RULE0).
    const gate = await requireSection(business_id, 'Overview');
    if (gate) return gate;

    const { data, error } = await supabase
      .from('business_features')
      .select('*')
      .eq('business_id', business_id)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return NextResponse.json({ features: data ?? [] });
  } catch (err) {
    Sentry.captureException(err, { tags: { route: 'aria/custom-features' } });
    return NextResponse.json({ features: [], error: 'internal' }, { status: 200 });
  }
}

export const GET = withErrorCapture('aria/custom-features', _GET)
