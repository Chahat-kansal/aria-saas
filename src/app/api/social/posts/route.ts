export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { resolveOwnerBusinessId } from '@/lib/community/resolveOwnerBusinessId'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// M21 — rescheduling, re-captioning or approving one post. Only the fields sent are changed
// (null clears a schedule); the handler keeps its own messages.
const UpdatePostBody = z.object({
  id: zId.nullish(),
  scheduled_for: z.string().nullish(),
  caption: z.string().nullish(),
  approval_status: z.string().nullish(),
}).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  // POS-1 — POS → Media sends no business, got a 400, and never showed a social picture. Without one: the open shop.
  const business_id = searchParams.get('business_id') ?? await resolveOwnerBusinessId(supabase, user.id);
  const status      = searchParams.get('status');
  const from        = searchParams.get('from');
  const to          = searchParams.get('to');

  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  const { data: biz } = await supabase.from('businesses').select('id')
    .eq('id', business_id).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  let query = supabase
    .from('social_posts')
    .select('id, platform, caption, hashtags, image_url, image_prompt, status, approval_status, scheduled_for, published_at, owner_request, aria_reasoning, reel_concept, reel_script, created_at')
    .eq('business_id', business_id)
    .order('scheduled_for', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: false });

  if (status) query = query.eq('status', status);
  if (from)   query = query.gte('scheduled_for', from);
  if (to)     query = query.lte('scheduled_for', to);

  const { data: posts, error } = await query.limit(100);
  if (error) {
    if (error.code === '42P01') return NextResponse.json({ posts: [] });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ posts: posts ?? [] });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, UpdatePostBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { id, scheduled_for, caption, approval_status } = body;

  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  // Verify ownership via business join
  const { data: post } = await supabase
    .from('social_posts')
    .select('id, business_id, businesses!inner(user_id)')
    .eq('id', id)
    .maybeSingle();

  // LIVE-REPAIR-3 — .single() errored on 0 rows; a missing post is now a 404.
  if (!post) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if ((post as any).businesses?.user_id !== user.id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const updates: Record<string, unknown> = {};
  if (scheduled_for !== undefined) {
    updates.scheduled_for = scheduled_for;
    updates.status = scheduled_for ? 'scheduled' : 'draft';
    // Owner scheduling their own post → auto-approve so publish cron picks it up
    if (scheduled_for) updates.approval_status = 'approved';
  }
  if (caption       !== undefined) updates.caption = caption;
  if (approval_status !== undefined) updates.approval_status = approval_status;

  const { data: updated, error } = await supabase
    .from('social_posts').update(updates).eq('id', id).select().maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!updated) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ post: updated });
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const { data: post } = await supabase
    .from('social_posts')
    .select('id, status, businesses!inner(user_id)')
    .eq('id', id)
    .maybeSingle();

  if (!post) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if ((post as any).businesses?.user_id !== user.id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (post.status === 'published') {
    return NextResponse.json({ error: 'Cannot delete published posts' }, { status: 400 });
  }

  // LIVE-REPAIR-3 — the delete's error was discarded, so a failed delete still returned ok.
  const { error: delErr } = await supabase.from('social_posts').delete().eq('id', id);
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET    = withErrorCapture('social/posts', _GET)
export const PATCH  = withErrorCapture('social/posts', _PATCH)
export const DELETE = withErrorCapture('social/posts', _DELETE)