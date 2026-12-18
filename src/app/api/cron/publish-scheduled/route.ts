export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { createClient } from '@supabase/supabase-js'

// LIVE-REPAIR-3 D5 — a post more than this far past its time is STALE: it is never published by
// this cron, its row is left exactly as it is, and it is logged and counted. A post meant for May
// must not go out publicly in December because a publish path started working again.
const STALE_AFTER_MS = 24 * 60 * 60 * 1000

export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const now = new Date()
  const staleCutoff = new Date(now.getTime() - STALE_AFTER_MS).toISOString()

  // Stale: approved + scheduled, but more than STALE_AFTER_MS overdue. Logged and counted only —
  // queried separately so they never take a slot in the publish batch below.
  const { data: stalePosts, error: staleErr } = await supabase
    .from('social_posts')
    .select('id, scheduled_for')
    .eq('approval_status', 'approved')
    .eq('status', 'scheduled')
    .lt('scheduled_for', staleCutoff)
    .limit(100)
  if (staleErr) console.error('[publish-scheduled] stale lookup failed:', staleErr.message)
  const stale = (stalePosts ?? []).length
  for (const p of stalePosts ?? []) {
    console.warn(`[publish-scheduled] post ${p.id} skipped as stale (scheduled_for ${p.scheduled_for}, > ${STALE_AFTER_MS / 3600000}h overdue)`)
  }

  // Find posts that are approved, scheduled, and whose time has arrived (within the stale window)
  const { data: posts, error: postsErr } = await supabase
    .from('social_posts')
    .select('id')
    .eq('approval_status', 'approved')
    .eq('status', 'scheduled')
    .gte('scheduled_for', staleCutoff)
    .lte('scheduled_for', now.toISOString())
    .limit(20)
  if (postsErr) {
    console.error('[publish-scheduled] due-post lookup failed:', postsErr.message)
    return NextResponse.json({ error: postsErr.message }, { status: 500 })
  }

  if (!posts || posts.length === 0) {
    return NextResponse.json({ ok: true, published: 0, stale })
  }

  const results = await Promise.allSettled(
    posts.map(p =>
      fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/social/posts/${p.id}/publish`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${process.env.CRON_SECRET}`,
        },
      })
    )
  )

  // LIVE-REPAIR-3 — a settled fetch is not a publish. Count a post as published only when the
  // publish route answered ok; everything else is failed, and its status is logged.
  let succeeded = 0
  let failed = 0
  results.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value.ok) { succeeded++; return }
    failed++
    const why = r.status === 'fulfilled' ? `HTTP ${r.value.status}` : String((r.reason as Error)?.message ?? r.reason)
    console.error(`[publish-scheduled] post ${posts[i].id} not published: ${why}`)
  })

  return NextResponse.json({ ok: true, published: succeeded, failed, stale, total: posts.length })
}