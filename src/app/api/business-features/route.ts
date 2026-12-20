export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zId, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional(), location: z.string().optional() }).passthrough()

// M21 — a custom feature added by hand. No in-repo caller, so the types are kept wide.
// The handler keeps its own messages and its own defaults.
const CreateFeatureBody = z.object({
  business_id: zId.nullish(),
  name: z.string().nullish(),
  description: z.string().nullish(),
  feature_type: z.string().nullish(),
  location: z.string().nullish(),
  display_order: zNumeric.nullish(),
  config: z.unknown(),
}).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id');
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const location = searchParams.get('location') ?? undefined;
  let q = supabase.from('business_features').select('*').eq('business_id', business_id).eq('is_active', true).order('display_order', { ascending: true });
  if (location) q = q.eq('location', location);

  const { data } = await q;
  return NextResponse.json({ features: data ?? [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateOptionalBody(req, CreateFeatureBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { business_id, name, description, feature_type, location = 'dashboard', display_order = 0, config = {} } = body;

  if (!business_id || !name || !feature_type) {
    return NextResponse.json({ error: 'business_id, name, feature_type required' }, { status: 400 });
  }

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data, error } = await supabase.from('business_features').insert({
    business_id, name, description, feature_type, location, display_order, config, is_active: true, created_by: 'manual',
  }).select('*').single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ feature: data }, { status: 201 });
}

export const GET = withErrorCapture('business-features', _GET)
export const POST = withErrorCapture('business-features', _POST)
