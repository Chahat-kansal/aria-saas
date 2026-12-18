export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { getAdminClient, logAdminAction, isAdminEmail } from '@/lib/admin';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag } from '@/lib/api/validate'

// LIVE-REPAIR-3 B5 — the update used to spread the whole body, so a request could rewrite id,
// flag_key or created_at. The writable list is the feature_flags columns from
// src/types/database.types.ts minus id, flag_key, created_at and updated_at (set below), so every
// non-protected column stays writable (RULE 0). The audit log still receives the body exactly as sent.
const FLAG_FIELDS = [
  'description', 'disabled_for_business_ids', 'enabled_for_business_ids', 'enabled_for_plans',
  'is_globally_enabled', 'label',
] as const
const FlagPatchBody = z.object({
  description: z.string().nullish(),
  disabled_for_business_ids: z.array(z.string()).nullish(),
  enabled_for_business_ids: z.array(z.string()).nullish(),
  enabled_for_plans: z.array(z.string()).nullish(),
  is_globally_enabled: zFlag.nullish(),
  label: z.string().nullish(),
}).passthrough()

async function _GET() {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAdminEmail(user.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const db = getAdminClient();
  const { data: flags, error } = await db.from('feature_flags').select('*').order('flag_key');
  if (error) {
    if (error.code === '42P01') return NextResponse.json({ flags: [] });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ flags: flags ?? [] });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAdminEmail(user.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { searchParams } = new URL(req.url);
  const flag_key = searchParams.get('flag_key');
  if (!flag_key) return NextResponse.json({ error: 'flag_key required' }, { status: 400 });

  const parsed = await validateBody(req, FlagPatchBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data as Record<string, unknown>;
  const update: Record<string, unknown> = {};
  for (const k of FLAG_FIELDS) if (k in body) update[k] = body[k];
  const db = getAdminClient();
  const { data, error } = await db.from('feature_flags')
    .update({ ...update, updated_at: new Date().toISOString() })
    .eq('flag_key', flag_key)
    .select().single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await logAdminAction({ admin_email: user.email!, action: 'change_feature_flag', target_type: 'feature_flag', target_id: flag_key, details: body });
  return NextResponse.json({ flag: data });
}

export const GET = withErrorCapture('admin/feature-flags', _GET)
export const PATCH = withErrorCapture('admin/feature-flags', _PATCH)
