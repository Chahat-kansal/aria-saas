export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag } from '@/lib/api/validate'

// M21 — which posts to approve in one go, and whether to publish them straight away.
// The handler keeps its own 'post_ids array required'.
const BulkApproveBody = z.object({
  post_ids: z.array(z.unknown()).nullish(),
  publish_now: zFlag.nullish(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, BulkApproveBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { post_ids, publish_now = false } = body

  if (!Array.isArray(post_ids) || post_ids.length === 0) {
    return NextResponse.json({ error: 'post_ids array required' }, { status: 400 })
  }

  // Fetch all posts with ownership check
  const { data: posts } = await supabase
    .from('social_posts')
    .select('id, business_id, scheduled_for, businesses!inner(user_id)')
    .in('id', post_ids)

  // Filter to only posts owned by this user
  const ownedPosts = (posts ?? []).filter(
    p => (p as any).businesses?.user_id === user.id
  )

  if (ownedPosts.length === 0) {
    return NextResponse.json({ error: 'No owned posts found in provided ids' }, { status: 403 })
  }

  const ownedIds = ownedPosts.map(p => p.id)
  let approved = 0
  let published = 0

  for (const post of ownedPosts) {
    // Determine new status
    const newStatus = publish_now
      ? 'approved' // the publish call below moves it on; 'publishing' is refused and took the approval with it
      : post.scheduled_for
        ? 'scheduled'
        : 'approved'

    const { error: apprErr } = await supabase.from('social_posts')
      .update({ approval_status: 'approved', status: newStatus })
      .eq('id', post.id)
    if (apprErr) {
      console.error('[bulk-approve] not approved:', post.id, apprErr.message)
      continue
    }

    approved++

    if (publish_now) {
      try {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_APP_URL}/api/social/posts/${post.id}/publish`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              // LIVE-REPAIR-3 A9 — the publish route reads no `x-internal-service` header (every call
              // here was a 401). It accepts the cron/internal secret as `Authorization: Bearer`, the
              // same way cron/publish-scheduled calls it.
              'Authorization': `Bearer ${process.env.CRON_SECRET ?? ''}`,
            },
          }
        )
        if (res.ok) published++
      } catch {
        // Non-fatal — post is already marked approved, can be published manually
      }
    }
  }

  return NextResponse.json({ ok: true, approved, published, total: ownedIds.length })
}

export const POST = withErrorCapture('social/posts/bulk-approve', _POST)