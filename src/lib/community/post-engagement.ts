import { supabaseAdmin } from '@/lib/supabase-admin'

export interface PostWithEngagement {
  id: string; post_type: string; likes_count: number; comments_count: number; saves_count: number; created_at: string; content: string
}

/**
 * A business's latest community posts with their likes, comments and saves. The counts are not columns on
 * community_posts: every like, comment and save is a row in community_post_engagement. Throws on a failed read.
 */
export async function postsWithEngagement(businessId: string, limit: number): Promise<PostWithEngagement[]> {
  const { data: posts, error } = await supabaseAdmin
    .from('community_posts')
    .select('id, post_type, title, body, created_at')
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error('community posts read failed: ' + error.message)
  if (!posts?.length) return []

  const counts = new Map<string, Record<string, number>>()
  for (let page = 0; page < 20; page++) {
    const { data: rows, error: engErr } = await supabaseAdmin
      .from('community_post_engagement')
      .select('post_id, engagement_type')
      .in('post_id', posts.map(p => p.id))
      .order('id', { ascending: true })
      .range(page * 1000, page * 1000 + 999)
    if (engErr) throw new Error('community engagement read failed: ' + engErr.message)
    for (const r of rows ?? []) {
      const c = counts.get(r.post_id as string) ?? {}
      c[r.engagement_type as string] = (c[r.engagement_type as string] ?? 0) + 1
      counts.set(r.post_id as string, c)
    }
    if ((rows ?? []).length < 1000) break
  }
  return posts.map(p => {
    const c = counts.get(p.id as string) ?? {}
    return {
      id: p.id as string, post_type: p.post_type as string, created_at: p.created_at as string, content: String(p.body ?? p.title ?? ''),
      likes_count: c.like ?? 0, comments_count: c.comment ?? 0, saves_count: c.save ?? 0,
    }
  })
}
