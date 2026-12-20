export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// M21 — the business whose social preferences are being saved. Every other key is a preference
// and is kept exactly as sent. The handler keeps its own 'business_id required'.
const SavePreferencesBody = z.object({
  business_id: z.string().nullish(),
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

  const { data: biz } = await supabase.from('businesses').select('id')
    .eq('id', business_id).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { data: prefs } = await supabase.from('social_preferences').select('*')
    .eq('business_id', business_id).maybeSingle();
  return NextResponse.json({ preferences: prefs });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, SavePreferencesBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { business_id, ...updates } = body;
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  const { data: biz } = await supabase.from('businesses').select('id')
    .eq('id', business_id).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { data, error } = await supabase.from('social_preferences')
    .upsert({ business_id, ...updates }, { onConflict: 'business_id' })
    .select().single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ preferences: data });
}

export const GET = withErrorCapture('social/preferences', _GET)
export const POST = withErrorCapture('social/preferences', _POST)
