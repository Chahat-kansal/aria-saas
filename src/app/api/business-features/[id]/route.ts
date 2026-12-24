export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { must } from '@/lib/db/saved'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zFlag, zNumeric } from '@/lib/api/validate'

// M21 — an edit to one custom feature. No screen in this repo sends it today, so the types are
// kept wide; only the six listed keys are ever written.
const BusinessFeaturePatchBody = z.object({
  name: z.string().nullish(),
  description: z.string().nullish(),
  config: z.unknown(),
  is_active: zFlag.nullish(),
  display_order: zNumeric.nullish(),
  location: z.string().nullish(),
}).passthrough()

async function verifyOwner(supabase: ReturnType<typeof import('@/lib/supabase-server').createServerSupabaseClient>, featureId: string, userId: string) {
  const { data } = await supabase
    .from('business_features')
    .select('id, business_id, businesses!inner(user_id)')
    .eq('id', featureId)
    .eq('businesses.user_id', userId)
    .maybeSingle();
  return data;
}

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const feature = await verifyOwner(supabase, params.id, user.id);
  if (!feature) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const parsed = await validateOptionalBody(req, BusinessFeaturePatchBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const allowed = ['name', 'description', 'config', 'is_active', 'display_order', 'location'];
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const k of allowed) {
    if (body[k] !== undefined) updates[k] = body[k];
  }

  const { data, error } = await supabase.from('business_features').update(updates).eq('id', params.id).select('*').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ feature: data });
}

async function _DELETE(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const feature = await verifyOwner(supabase, params.id, user.id);
  if (!feature) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  must(await supabase.from('business_features').update({ is_active: false, updated_at: new Date().toISOString() }).eq('id', params.id), 'business_features update');
  return NextResponse.json({ ok: true });
}

export const PATCH = withErrorCapture('business-features/[id]', _PATCH)
export const DELETE = withErrorCapture('business-features/[id]', _DELETE)
