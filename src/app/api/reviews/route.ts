export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional(), id: z.string().optional() }).passthrough()

// LIVE-REPAIR-3 B4 — PATCH used to write the raw body, so a request could rewrite business_id /
// id / created_at and move a review into another business. No in-repo caller sends a PATCH here,
// so this list is the reviews columns from src/types/database.types.ts minus id, business_id and
// created_at. Other keys are accepted and not written.
const REVIEW_FIELDS = [
  'content', 'customer_id', 'customer_name', 'phone', 'platform', 'rating', 'request_sent_at',
  'responded_at', 'response', 'reviewer_name', 'sentiment', 'text',
] as const
const ReviewPatchBody = z.object({
  content: z.string().nullish(),
  customer_id: z.string().nullish(),
  customer_name: z.string().nullish(),
  phone: z.string().nullish(),
  platform: z.string().nullish(),
  rating: zNumeric.nullish(),
  request_sent_at: z.string().nullish(),
  responded_at: z.string().nullish(),
  response: z.string().nullish(),
  reviewer_name: z.string().nullish(),
  sentiment: z.string().nullish(),
  text: z.string().nullish(),
}).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id');
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  // LIVE-REPAIR-3 — .maybeSingle(): a business the user does not own is 0 rows, which is a 404,
  // not a PGRST116 error. A real read error is a 500.
  const { data: biz, error: bizErr } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).maybeSingle();
  if (bizErr) return NextResponse.json({ error: bizErr.message }, { status: 500 });
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data, error: e } = await supabase
    .from('reviews')
    .select('*')
    .eq('business_id', business_id)
    .order('created_at', { ascending: false })
    .limit(50);

  if (e) return NextResponse.json({ error: e.message }, { status: 500 });
  return NextResponse.json({ reviews: data ?? [] });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const parsed = await validateBody(req, ReviewPatchBody);
  if ('error' in parsed) return parsed.error;
  const raw = parsed.data as Record<string, unknown>;
  const body: Record<string, unknown> = {};
  for (const k of REVIEW_FIELDS) if (k in raw) body[k] = raw[k];
  const { data: review, error: reviewErr } = await supabase.from('reviews').select('business_id').eq('id', id).maybeSingle();
  if (reviewErr) return NextResponse.json({ error: reviewErr.message }, { status: 500 });
  if (!review) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data: biz, error: bizErr } = await supabase.from('businesses').select('id').eq('id', review.business_id).eq('user_id', user.id).maybeSingle();
  if (bizErr) return NextResponse.json({ error: bizErr.message }, { status: 500 });
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { error: e } = await supabase.from('reviews').update(body).eq('id', id);
  if (e) return NextResponse.json({ error: e.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('reviews', _GET)
export const PATCH = withErrorCapture('reviews', _PATCH)
