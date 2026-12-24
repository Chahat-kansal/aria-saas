export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { resolveOwnerBusinessId as getBid } from '@/lib/community/resolveOwnerBusinessId'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ following_business_id: z.string().optional() }).passthrough()

// M21 B6 — owner follows another business.
const B2bFollowBody = z.object({ following_business_id: zId.nullish() }).passthrough()

// GET — the businesses this owner's active business is following (B2B network)
async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const { data } = await supabaseAdmin.from('community_business_follows')
    .select('id, following_business_id, followed_at, businesses!community_business_follows_following_business_id_fkey(name, logo_url, industry, city, suburb, community_verified)')
    .eq('follower_business_id', bid)
    .order('followed_at', { ascending: false })
  return NextResponse.json({ follows: data ?? [], business_id: bid })
}

// POST — follow another business
async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const bodyParse = await validateOptionalBody(req, B2bFollowBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as { following_business_id?: string }
  if (!body.following_business_id) return NextResponse.json({ error: 'following_business_id required' }, { status: 400 })
  if (body.following_business_id === bid) return NextResponse.json({ error: 'A business cannot follow itself.' }, { status: 400 })

  // Verify the target exists
  const { data: target } = await supabaseAdmin.from('businesses').select('id').eq('id', body.following_business_id).maybeSingle()
  if (!target) return NextResponse.json({ error: 'Business not found.' }, { status: 404 })

  const { error } = await supabaseAdmin.from('community_business_follows').upsert({
    follower_business_id: bid,
    following_business_id: body.following_business_id,
  }, { onConflict: 'follower_business_id,following_business_id' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

// DELETE — unfollow
async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const following_business_id = searchParams.get('following_business_id')
  if (!following_business_id) return NextResponse.json({ error: 'following_business_id required' }, { status: 400 })

  must(await supabaseAdmin.from('community_business_follows')
    .delete()
    .eq('follower_business_id', bid)
    .eq('following_business_id', following_business_id), 'community_business_follows delete')
  return NextResponse.json({ ok: true })
}

export const GET    = withErrorCapture('community/owner/b2b-follows', _GET)
export const POST   = withErrorCapture('community/owner/b2b-follows', _POST)
export const DELETE = withErrorCapture('community/owner/b2b-follows', _DELETE)
