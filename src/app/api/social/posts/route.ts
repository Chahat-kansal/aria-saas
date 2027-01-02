export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { isTillDraft } from '@/lib/social/till-draft'
import { resolveOwnerBusinessId } from '@/lib/community/resolveOwnerBusinessId'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { connectionsOf, NOT_CHECKED, whyItCannotGo } from '@/lib/social/can-post'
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
  image_url: z.string().nullish(),
  image_credit: z.string().nullish(),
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

  const COLS = 'id, platform, caption, hashtags, image_url, image_prompt, status, approval_status, scheduled_for, published_at, platform_url, publish_error, owner_request, aria_reasoning, reel_concept, reel_script, created_at, industry_context' as const;
  let query = supabase
    .from('social_posts')
    .select(COLS)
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
  // MS-GROW — a draft with no time sorts after every post that has one, so a shop with 100 of those never saw what was waiting. They are read on their own.
  let all = posts ?? [];
  if (!status && !from && !to && all.length === 100) {
    const waiting = await supabase.from('social_posts').select(COLS).eq('business_id', business_id).eq('status', 'draft').is('scheduled_for', null).order('created_at', { ascending: false }).limit(50);
    if (waiting.error) return NextResponse.json({ error: waiting.error.message }, { status: 500 });
    const had = new Set(all.map(p => p.id)); all = [...all, ...(waiting.data ?? []).filter(p => !had.has(p.id))];
  }
  return NextResponse.json({ posts: all.map(({ industry_context, ...p }) => ({ ...p, from_till: isTillDraft(industry_context) })) });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, UpdatePostBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { id, scheduled_for, caption, approval_status, image_url, image_credit } = body;

  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  // Verify ownership via business join
  const { data: post } = await supabase
    .from('social_posts')
    .select('id, business_id, platform, image_url, video_url, status, scheduled_for, businesses!inner(user_id)')
    .eq('id', id)
    .maybeSingle();

  // LIVE-REPAIR-3 — .single() errored on 0 rows; a missing post is now a 404.
  if (!post) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if ((post as any).businesses?.user_id !== user.id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // M180 — approving a draft that already has a time schedules it, as Approve does everywhere else. It used to stay a draft for ever.
  const approvesTimed = approval_status === 'approved' && scheduled_for === undefined && !!post.scheduled_for && post.status === 'draft';
  if (scheduled_for || approvesTimed) {
    if (post.status === 'published' || post.status === 'generating') return NextResponse.json({ error: 'This post has already gone out, or is going out now.' }, { status: 409 });
    const conn = await connectionsOf(supabase, post.business_id as string);
    if (conn.error) return NextResponse.json({ error: NOT_CHECKED }, { status: 500 });
    const why = whyItCannotGo(post, conn.by.get(post.platform as string));
    if (why) return NextResponse.json({ error: why, not_ready: true }, { status: 409 });
  }

  if (image_url !== undefined && (post.status === 'published' || post.status === 'generating')) return NextResponse.json({ error: 'This post has already gone out, or is going out now.' }, { status: 409 });

  const updates: Record<string, unknown> = {};
  // A picture chosen for a post changes the picture and nothing else: it never approves.
  if (image_url !== undefined) updates.image_url = image_url;
  if (image_credit !== undefined) updates.image_credit = image_credit;
  if (approvesTimed) updates.status = 'scheduled';
  if (scheduled_for !== undefined) {
    updates.scheduled_for = scheduled_for;
    updates.status = scheduled_for ? 'scheduled' : 'draft';
    // Owner scheduling their own post → auto-approve so publish cron picks it up
    if (scheduled_for) { updates.approval_status = 'approved'; updates.publish_error = null; }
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