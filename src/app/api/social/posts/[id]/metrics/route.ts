export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — the engagement numbers an owner logs for one post. Each is optional; only those sent are written.
const MetricsBody = z.object({
  impressions: z.number().nullish(),
  likes: z.number().nullish(),
  comments: z.number().nullish(),
  shares: z.number().nullish(),
  saves: z.number().nullish(),
}).passthrough()

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, MetricsBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { impressions, likes, comments, shares, saves } = body

  const { data: post, error: postErr } = await supabaseAdmin.from('social_posts').select('id, business_id, engagement_data').eq('id', params.id).maybeSingle()
  if (postErr) return NextResponse.json({ error: postErr.message }, { status: 500 })
  if (!post) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: biz } = await supabaseAdmin.from('businesses').select('id').eq('id', post.business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // The columns are likes / comments / shares; there is none for saves, which is kept in engagement_data.
  const updates: Record<string, unknown> = {}
  if (impressions !== undefined) updates.impressions = impressions
  if (likes !== undefined) updates.likes = likes
  if (comments !== undefined) updates.comments = comments
  if (shares !== undefined) updates.shares = shares
  if (saves !== undefined) updates.engagement_data = { ...((post.engagement_data as Record<string, unknown> | null) ?? {}), saves }
  if (!Object.keys(updates).length) return NextResponse.json({ error: 'No numbers given' }, { status: 400 })

  try {
    const { data, error } = await supabaseAdmin.from('social_posts').update(updates).eq('id', params.id).select('id').single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, post: data })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

export const PATCH = withErrorCapture('social/posts/metrics', _PATCH)
