export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { openTokens } from '@/lib/integrations/token-store'
import { whyItCannotGo } from '@/lib/social/can-post'
import { withErrorCapture } from '@/lib/api/with-error-capture'

type Params = { params: Promise<{ id: string }> }

async function _POST(req: Request, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()

  // Allow cron invocations authenticated with CRON_SECRET (no user session in cron context)
  const authHeader = req.headers.get('authorization')?.replace('Bearer ', '')
  const isCron = !!authHeader && !!process.env.CRON_SECRET && authHeader === process.env.CRON_SECRET

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let post: any = null

  // LIVE-REPAIR-3 A9-follow-up — a cron/internal call carries no user session, so the cookie
  // (anon-key) client is blocked by RLS and could never find the post. The cron path reads and
  // writes with supabaseAdmin, every write scoped by the post's own business_id. The cookie path
  // below is unchanged and keeps using the session client.
  const db = isCron ? supabaseAdmin : supabase
  // Writes on the cron path are pinned to the post's own business; the cookie path is as before.
  const scopeToPost = <Q extends { eq: (c: string, v: unknown) => Q }>(q: Q): Q =>
    isCron ? q.eq('business_id', post.business_id) : q

  if (isCron) {
    // Cron path: fetch post directly (no user ownership check needed — cron is trusted)
    const { data, error: postErr } = await supabaseAdmin
      .from('social_posts')
      .select('*, businesses!inner(user_id, name)')
      .eq('id', id)
      .maybeSingle()
    if (postErr) return NextResponse.json({ error: postErr.message }, { status: 500 })
    post = data as Record<string, unknown> | null
    if (!post) return NextResponse.json({ error: 'Post not found' }, { status: 404 })
  } else {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    // Fetch post with ownership check via business join
    const { data } = await supabase
      .from('social_posts')
      .select('*, businesses!inner(user_id, name)')
      .eq('id', id)
      .single()

    if (!data || (data as any).businesses?.user_id !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    post = data as Record<string, unknown>
  }

  // Get the active connection for this platform
  const { data: connection, error: connErr } = await db
    .from('social_connections')
    .select('*')
    .eq('business_id', post.business_id)
    .eq('platform', post.platform)
    .eq('is_active', true)
    .maybeSingle()

  if (connErr) return NextResponse.json({ error: connErr.message }, { status: 500 })
  const blocked = whyItCannotGo(post, connection)
  if (blocked && !isCron) return NextResponse.json({ error: blocked }, { status: 400 })

  // M180 — ONCE EACH. Whoever moves the post out of waiting sends it; the database lets one caller do that, so two runs
  // that overlap (or a second press) cannot both send. 'publishing' is not an allowed status; 'generating' is "in progress".
  const waiting = isCron ? ['scheduled', 'approved'] : ['draft', 'approved', 'scheduled', 'failed', 'pending_approval', 'skipped']
  const { data: mine, error: claimErr } = await scopeToPost(db.from('social_posts')
    .update({ status: 'generating' })
    .eq('id', id).in('status', waiting)).select('id')
  if (claimErr) return NextResponse.json({ error: claimErr.message }, { status: 500 })
  if (!mine?.length) return NextResponse.json({ error: 'This post has already gone out, or is going out now.', taken: true }, { status: 409 })

  if (blocked) {
    // Its time came and it cannot go: said on the post, once, instead of trying again until it is too old.
    const { error: e } = await scopeToPost(db.from('social_posts').update({ status: 'failed', publish_error: blocked }).eq('id', id))
    if (e) console.error('[social/publish] status=failed update failed:', e.message)
    return NextResponse.json({ error: blocked }, { status: 400 })
  }
  // The connection is saved encrypted (integrations/facebook/callback); it was sent to Facebook as it was stored.
  connection.access_token = (await openTokens('social_connections', { business_id: String(post.business_id), platform: String(post.platform) }, String(post.business_id), { access_token: connection.access_token })).access_token

  try {
    let platformPostId: string | null = null
    let platformUrl: string | null = null

    const fullCaption = post.caption +
      (post.hashtags?.length ? '\n\n' + (post.hashtags as string[]).join(' ') : '')

    if (post.platform === 'instagram') {
      const igId = connection.instagram_account_id
      if (!igId) throw new Error('No Instagram account linked to this connection')

      // Step 1: create media container
      const containerRes = await fetch(
        `https://graph.facebook.com/v25.0/${igId}/media`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image_url: (post.image_url as string | null) ?? null,
            caption: fullCaption,
            access_token: connection.access_token,
          }),
        }
      )
      const containerData = await containerRes.json()
      console.log('[social/publish] IG container response:', JSON.stringify(containerData).slice(0, 300))
      if (!containerData.id) {
        throw new Error(JSON.stringify(containerData.error ?? containerData))
      }

      // Step 2: publish container
      const publishRes = await fetch(
        `https://graph.facebook.com/v25.0/${igId}/media_publish`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            creation_id: containerData.id,
            access_token: connection.access_token,
          }),
        }
      )
      const publishData = await publishRes.json()
      if (!publishData.id) {
        throw new Error(JSON.stringify(publishData.error ?? publishData))
      }

      platformPostId = publishData.id
      platformUrl = `https://www.instagram.com/p/${publishData.id}`

    } else if (post.platform === 'facebook') {
      const pageId = connection.platform_page_id
      if (!pageId) throw new Error('No Facebook Page linked to this connection')

      const imageUrl = post.image_url as string | null
      let postData: Record<string, unknown>

      if (imageUrl) {
        const photoRes = await fetch(
          `https://graph.facebook.com/v25.0/${pageId}/photos`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: imageUrl,
              caption: fullCaption,
              access_token: connection.access_token,
            }),
          }
        )
        postData = await photoRes.json()
        if (!postData.id && !postData.post_id) {
          console.error('[social/publish] Facebook photo error:', JSON.stringify(postData))
        }
      } else {
        const postRes = await fetch(
          `https://graph.facebook.com/v25.0/${pageId}/feed`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: fullCaption,
              access_token: connection.access_token,
            }),
          }
        )
        postData = await postRes.json()
      }

      if (!postData.id && !postData.post_id) {
        throw new Error(JSON.stringify((postData as any).error ?? postData))
      }

      platformPostId = (postData.post_id ?? postData.id) as string
      platformUrl = `https://www.facebook.com/${platformPostId}`
    }

    // Already published on the platform — a failed status write is logged, not turned into a
    // 500 that would invite a retry (and a duplicate post).
    const { error: pubErr } = await scopeToPost(db.from('social_posts')
      .update({
        status: 'published',
        published_at: new Date().toISOString(),
        platform_post_id: platformPostId,
        platform_url: platformUrl,
        publish_error: null,
        approval_status: 'approved',
      })
      .eq('id', id))
    if (pubErr) console.error('[social/publish] status=published update failed:', pubErr.message)

    return NextResponse.json({ ok: true, platform_post_id: platformPostId, platform_url: platformUrl })

  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err)
    console.error('[social/publish]', errorMsg)

    const { error: failErr } = await scopeToPost(db.from('social_posts')
      .update({ status: 'failed', publish_error: errorMsg.slice(0, 500) })
      .eq('id', id))
    if (failErr) console.error('[social/publish] status=failed update failed:', failErr.message)

    return NextResponse.json({ error: errorMsg }, { status: 500 })
  }
}

export const POST = withErrorCapture('social/posts/publish', _POST)