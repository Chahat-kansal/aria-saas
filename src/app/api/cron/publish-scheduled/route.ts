export const runtime = 'nodejs'
export const maxDuration = 300
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { createClient } from '@/lib/supabase-fresh'
import { agentOn } from '@/lib/agents/switch'

// M180 — every 5 minutes (vercel.json). It ran once a day, at 09:00 UTC, whatever time the owner picked. It still runs in
// dispatch/h09 as well: the publish route lets one caller send a post, so a second run finds nothing to do.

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
  // MS-FOOD — this runs every 5 minutes. One line with the count; which posts they are is said once a day, in the 09:00 UTC run.
  if (stale > 0) {
    const daily = now.getUTCHours() === 9 && now.getUTCMinutes() < 5
    console.warn(`[publish-scheduled] ${stale}${stale === 100 ? ' or more' : ''} stale posts left alone (> ${STALE_AFTER_MS / 3600000}h overdue)${daily ? ': ' + (stalePosts ?? []).map(p => p.id).join(', ') : ''}`)
  }

  // M180 — a post that has been "going out" for an hour was cut off part way. Whether it reached the platform is not
  // known, so it is never sent again by itself: it is marked, and the owner looks.
  const { data: stuck, error: stuckErr } = await supabase
    .from('social_posts')
    .select('id')
    .eq('approval_status', 'approved')
    .eq('status', 'generating')
    .is('platform_post_id', null).is('fal_request_id', null)
    .gte('scheduled_for', staleCutoff)
    .lt('scheduled_for', new Date(now.getTime() - 60 * 60 * 1000).toISOString())
    .limit(20)
  if (stuckErr) console.error('[publish-scheduled] cut-off lookup failed:', stuckErr.message)
  for (const p of stuck ?? []) {
    const { error } = await supabase.from('social_posts')
      .update({ status: 'failed', publish_error: 'Aria was cut off while sending this and cannot tell whether it went out. Look at your page before you send it again.' })
      .eq('id', p.id).eq('status', 'generating')
    if (error) console.error('[publish-scheduled] cut-off post not marked:', p.id, error.message)
  }

  // Find posts that are approved, scheduled, and whose time has arrived (within the stale window)
  const { data: due, error: postsErr } = await supabase
    .from('social_posts')
    .select('id, business_id')
    .eq('approval_status', 'approved')
    .eq('status', 'scheduled')
    .gte('scheduled_for', staleCutoff)
    .lte('scheduled_for', now.toISOString())
    .order('scheduled_for', { ascending: true })
    .limit(20)
  if (postsErr) {
    console.error('[publish-scheduled] due-post lookup failed:', postsErr.message)
    return NextResponse.json({ error: postsErr.message }, { status: 500 })
  }

  // MS-OFF-SWITCH — the one rule for every job that acts: off, or cannot be read, and nothing goes out. The post keeps waiting.
  const shops = [...new Set((due ?? []).map(p => p.business_id as string))]
  const on = new Map(await Promise.all(shops.map(async b => [b, await agentOn(b, 'social_posts')] as const)))
  const posts = (due ?? []).filter(p => on.get(p.business_id as string))

  if (posts.length === 0) {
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
  let taken = 0 // another run has it
  results.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value.ok) { succeeded++; return }
    if (r.status === 'fulfilled' && r.value.status === 409) { taken++; return }
    failed++
    const why = r.status === 'fulfilled' ? `HTTP ${r.value.status}` : String((r.reason as Error)?.message ?? r.reason)
    console.error(`[publish-scheduled] post ${posts[i].id} not published: ${why}`)
  })

  return NextResponse.json({ ok: true, published: succeeded, failed, taken, stale, total: posts.length })
}