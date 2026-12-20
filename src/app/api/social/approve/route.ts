export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional(), post_id: z.string().optional() }).passthrough()

// M21 — approve a drafted post, with any edits the owner made to it. The handler keeps its own messages.
const ApproveBody = z.object({
  post_id: z.string().nullish(),
  business_id: z.string().nullish(),
  edited_caption: z.string().nullish(),
  edited_hashtags: z.array(z.unknown()).nullish(),
  image_url: z.string().nullish(),
  scheduled_for: z.string().nullish(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, ApproveBody);
  if ('error' in parsed) return parsed.error;
  const { post_id, business_id, edited_caption, edited_hashtags, image_url, scheduled_for } = parsed.data;
  if (!post_id || !business_id) return NextResponse.json({ error: 'post_id and business_id required' }, { status: 400 });

  const { data: biz } = await supabase.from('businesses').select('id')
    .eq('id', business_id).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const updates: Record<string, any> = {
    status: 'approved',
    approval_status: 'approved',
    approved_at: new Date().toISOString(),
  };
  if (edited_caption !== undefined) updates.caption = edited_caption;
  if (edited_hashtags !== undefined) updates.hashtags = edited_hashtags;
  if (image_url !== undefined) updates.image_url = image_url;
  if (scheduled_for !== undefined) updates.scheduled_for = scheduled_for;

  // LIVE-REPAIR-3 D5 — founder decision: approved + due = post, and the one publisher
  // (cron/publish-scheduled) selects status='scheduled' AND approval_status='approved'. An approved
  // post WITH a time is therefore 'scheduled'; without one it stays 'approved'. The time may come
  // from this request or already be on the row (growth posts and suggestions are drafted with one).
  let effectiveScheduledFor: string | null | undefined = scheduled_for;
  if (scheduled_for === undefined) {
    const { data: current, error: readErr } = await supabase.from('social_posts')
      .select('scheduled_for').eq('id', post_id).eq('business_id', business_id).maybeSingle();
    if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 });
    effectiveScheduledFor = (current?.scheduled_for as string | null | undefined) ?? null;
  }
  if (effectiveScheduledFor) updates.status = 'scheduled';

  const { data: post, error } = await supabase.from('social_posts')
    .update(updates)
    .eq('id', post_id)
    .eq('business_id', business_id)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ post });
}

// Skip a post
async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const post_id = searchParams.get('post_id');
  const business_id = searchParams.get('business_id');
  if (!post_id || !business_id) return NextResponse.json({ error: 'post_id and business_id required' }, { status: 400 });

  // LIVE-REPAIR-3 A7 — same ownership check as POST above; this handler relied on RLS alone.
  const { data: biz, error: bizErr } = await supabase.from('businesses').select('id')
    .eq('id', business_id).eq('user_id', user.id).maybeSingle();
  if (bizErr) return NextResponse.json({ error: bizErr.message }, { status: 500 });
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { error } = await supabase.from('social_posts')
    .update({ status: 'skipped' })
    .eq('id', post_id)
    .eq('business_id', business_id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const POST = withErrorCapture('social/approve', _POST)
export const DELETE = withErrorCapture('social/approve', _DELETE)
