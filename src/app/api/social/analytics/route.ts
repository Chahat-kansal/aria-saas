export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { resolveMembership, maySeeReports } from '@/lib/access/membership';
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone';
import { getRevenueByDay } from '@/lib/aria/revenue-snapshot';
import { addDaysYmd, businessToday, toAESTWallClock } from '@/lib/date-au';
import { AROUND_NOTE, aroundPost } from '@/lib/social/around-post';
import { withErrorCapture } from '@/lib/api/with-error-capture';

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle();
  return data?.id ?? null;
}

interface PostRow { id: string; platform: string; caption: string | null; image_url: string | null; published_at: string | null; created_at: string; impressions?: number | null; reach?: number | null; likes?: number | null; comments?: number | null; shares?: number | null }

/** M180b — the till around the last ten posts that went out. Takings, so only for someone who may see them. */
async function salesAround(userId: string, bid: string, rows: PostRow[]) {
  const out = rows.filter(p => p.published_at).sort((a, b) => b.published_at!.localeCompare(a.published_at!)).slice(0, 10);
  if (!out.length || !maySeeReports(await resolveMembership(userId, bid))) return null;
  const tz = await resolveBusinessTimezone(bid), oldest = toAESTWallClock(out[out.length - 1].published_at!, tz).toISOString().slice(0, 10);
  const days = await getRevenueByDay(bid, addDaysYmd(oldest, -43), businessToday(tz), tz), now = toAESTWallClock(new Date().toISOString(), tz);
  return { note: AROUND_NOTE, posts: out.map(p => ({ id: p.id, caption: p.caption, says: aroundPost(toAESTWallClock(p.published_at!, tz), now, days).says })) };
}

async function _GET() {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ posts: [], summary: null });

  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const { data: posts, error: postsErr } = await supabase.from('social_posts')
    .select('id, platform, caption, image_url, published_at, created_at, impressions, reach, likes, comments, shares')
    .eq('business_id', bid)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(200);

  if (postsErr) return NextResponse.json({ error: 'Your posts could not be read just now.' }, { status: 500 });

  const rows = (posts ?? []) as PostRow[];
  const totals = rows.reduce((acc, p) => {
    acc.impressions += Number(p.impressions ?? 0);
    acc.reach += Number(p.reach ?? 0);
    acc.likes += Number(p.likes ?? 0);
    acc.comments += Number(p.comments ?? 0);
    acc.shares += Number(p.shares ?? 0);
    return acc;
  }, { impressions: 0, reach: 0, likes: 0, comments: 0, shares: 0 });

  const engagementRate = totals.impressions > 0
    ? ((totals.likes + totals.comments + totals.shares) / totals.impressions) * 100
    : 0;

  // Top post by engagement
  const topPost = rows.length > 0 ? rows.map(p => ({
    ...p,
    engagement: Number(p.likes ?? 0) + Number(p.comments ?? 0) + Number(p.shares ?? 0),
  })).sort((a, b) => b.engagement - a.engagement)[0] : null;

  // Content type breakdown (image vs text)
  const byType = { image: 0, text: 0 };
  for (const p of rows) {
    if (p.image_url) byType.image += Number(p.likes ?? 0) + Number(p.comments ?? 0);
    else byType.text += Number(p.likes ?? 0) + Number(p.comments ?? 0);
  }

  let around: Awaited<ReturnType<typeof salesAround>> = null, around_error: string | undefined;
  try { around = await salesAround(user.id, bid, rows); } catch (e) { console.error('[social/analytics] sales around posts:', (e as Error).message); around_error = 'Sales around each post could not be read just now.'; }

  return NextResponse.json({
    around, ...(around_error ? { around_error } : {}),
    posts: rows,
    summary: { totals, engagement_rate: engagementRate, top_post: topPost, by_type: byType, count: rows.length },
  });
}

export const GET = withErrorCapture('social/analytics', _GET);
