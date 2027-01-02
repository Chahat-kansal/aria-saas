export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional(), type: z.string().optional() }).passthrough()

// M21 — a new brand/family/tag label. The handler keeps its own messages.
const ClassificationPostBody = z.object({
  type: z.string().nullish(),
  name: z.string().nullish(),
}).passthrough()

// M21 — renaming a brand/family/tag label. The handler keeps its own messages.
const ClassificationPatchBody = z.object({
  type: z.string().nullish(),
  id: zId.nullish(),
  name: z.string().nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
  return data?.id ?? null;
}

const TABLE_MAP: Record<string, string> = {
  brand: 'pos_brands',
  family: 'pos_families',
  tag: 'pos_tags',
};

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const type = searchParams.get('type') ?? 'brand';
  const table = TABLE_MAP[type];
  if (!table) return NextResponse.json({ error: 'Invalid type. Use: brand, family, tag' }, { status: 400 });

  // TS-1 PHASE 5 — TAGS ONLY: drop labels whose expiry has passed.
  // pos_tags gained expires_at in 20260901103017. This route was its ONLY reader and had no
  // filter, so an expired label would keep being returned as if it still applied — the exact
  // thing "expired labels drop out of reads" forbids. Scoped to `type=tag` so brands and
  // families are byte-for-byte unchanged; `select('*')` is left alone (narrowing it would drop
  // fields an existing client may read). A null expires_at means "never expires" and must still
  // be returned, which is why this is an OR and not `gt` alone.
  let query = supabase.from(table).select('*').eq('business_id', bid);
  if (table === 'pos_tags') {
    // M148 — and only the shop's own tag list: a label put on one customer (team/labels.ts) is not a tag to choose from.
    query = query.is('subject_type', null).or('expires_at.is.null,expires_at.gt.' + new Date().toISOString());
  }
  const { data, error } = await query.order('name');
  if (error) {
    if (error.code === '42P01') return NextResponse.json({ items: [] });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ items: data ?? [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 });

  const parsed = await validateBody(req, ClassificationPostBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { type, name } = body;
  if (!type || !name) return NextResponse.json({ error: 'type and name required' }, { status: 400 });
  const table = TABLE_MAP[type];
  if (!table) return NextResponse.json({ error: 'Invalid type' }, { status: 400 });

  const { data, error } = await supabase.from(table).insert({ business_id: bid, name }).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ item: data });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, ClassificationPatchBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { type, id, name } = body;
  const table = TABLE_MAP[type as string];
  if (!table || !id) return NextResponse.json({ error: 'type and id required' }, { status: 400 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 });

  const { error } = await supabase.from(table).update({ name }).eq('id', id).eq('business_id', bid);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const type = searchParams.get('type') ?? '';
  const id   = searchParams.get('id') ?? '';
  const table = TABLE_MAP[type];
  if (!table || !id) return NextResponse.json({ error: 'type and id required' }, { status: 400 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 });

  const { error } = await supabase.from(table).delete().eq('id', id).eq('business_id', bid);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('pos/classifications', _GET)
export const POST = withErrorCapture('pos/classifications', _POST)
export const PATCH = withErrorCapture('pos/classifications', _PATCH)
export const DELETE = withErrorCapture('pos/classifications', _DELETE)
