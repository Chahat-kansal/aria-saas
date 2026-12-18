export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — a draft social post. Only business_id is needed; the rest have the handler's own
// defaults. The handler keeps its own 'business_id required'.
const CreatePostBody = z.object({
  business_id: z.string().nullish(),
  platform: z.string().nullish(),
  caption: z.string().nullish(),
  hashtags: z.array(z.unknown()).nullish(),
  post_type: z.string().nullish(),
  video_url: z.string().nullish(),
  image_url: z.string().nullish(),
}).passthrough()

async function _POST(req: NextRequest) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, CreatePostBody)
  if ('error' in parsed) return parsed.error
  const {
    business_id,
    platform = 'instagram',
    caption = '',
    hashtags = [],
    post_type = 'reel',
    video_url = null,
    image_url = null,
  } = parsed.data

  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id')
    .eq('id', business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: post, error } = await supabaseAdmin
    .from('social_posts')
    .insert({
      business_id, platform, caption, hashtags,
      status: 'draft', post_type,
      ...(video_url ? { video_url } : {}),
      ...(image_url ? { image_url } : {}),
    })
    .select().single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ post })
}

export const POST = withErrorCapture('social/posts/create', _POST)
