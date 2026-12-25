import { must } from '@/lib/db/saved'
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { isAdminEmail } from '@/lib/admin'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
export const dynamic = 'force-dynamic'

// M21 — which influencer post to approve. The handler keeps its own 'post_id required'.
const ApproveInfluencerPostBody = z.object({
  post_id: z.string().nullish(),
}).passthrough()

export async function POST(req: NextRequest) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !isAdminEmail(user.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const parsed = await validateBody(req, ApproveInfluencerPostBody)
  if ('error' in parsed) return parsed.error
  const { post_id } = parsed.data
  if (!post_id) return NextResponse.json({ error: 'post_id required' }, { status: 400 })
  must(await supabaseAdmin.from('aria_influencer_posts').update({ status: 'approved' }).eq('id', post_id), 'aria_influencer_posts update')
  return NextResponse.json({ ok: true })
}
