export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { resolveOwnerBusinessId as getBid } from '@/lib/community/resolveOwnerBusinessId'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zFlag, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// M21 B6 — owner saves a highlight. post_ids is filtered to strings by the handler, so any list passes.
const HighlightBody = z.object({
  title: z.union([z.string(), z.number()]).nullish(),
  post_ids: z.array(z.unknown()).nullish(),
  cover_url: z.string().nullish(),
  use_latest_story: zFlag.nullish(),
}).passthrough()

// CX-OWNER-TRUST-2 — owner management of story highlights shown on the public community profile.


async function resolveOwner(): Promise<{ bid: string } | { error: NextResponse }> {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const bid = await getBid(supabase, user.id)
  if (!bid) return { error: NextResponse.json({ error: 'No business' }, { status: 400 }) }
  return { bid }
}

async function _GET() {
  const r = await resolveOwner()
  if ('error' in r) return r.error
  const { data, error } = await supabaseAdmin.from('community_story_highlights')
    .select('id, title, cover_url, post_ids, display_order, created_at')
    .eq('business_id', r.bid)
    .order('display_order', { ascending: true }).order('created_at', { ascending: true })
  // FIX-SWEEP-A P13 (RULE 7) — a failed read is not "no highlights".
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ highlights: data ?? [] })
}

async function _POST(req: Request) {
  const r = await resolveOwner()
  if ('error' in r) return r.error
  const bodyParse = await validateOptionalBody(req, HighlightBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as { title?: string; post_ids?: string[]; cover_url?: string; use_latest_story?: boolean }
  const title = (body.title ?? '').toString().trim().slice(0, 32)
  if (!title) return NextResponse.json({ error: 'Title is required.' }, { status: 400 })

  let postIds = Array.isArray(body.post_ids) ? body.post_ids.filter(x => typeof x === 'string').slice(0, 20) : []
  let coverUrl = body.cover_url ?? null

  // "use latest story" (or no posts supplied) → auto-pick the most recent story post for this business.
  if (postIds.length === 0 || body.use_latest_story) {
    const { data: latest, error: latestErr } = await supabaseAdmin.from('community_posts')
      .select('id, media_urls')
      .eq('business_id', r.bid).eq('is_story', true)
      .order('published_at', { ascending: false }).limit(1).maybeSingle()
    // FIX-SWEEP-A P13 — a failed read used to save a highlight with no story in it.
    if (latestErr) return NextResponse.json({ error: latestErr.message }, { status: 500 })
    if (latest) {
      postIds = [latest.id as string]
      if (!coverUrl) coverUrl = Array.isArray(latest.media_urls) ? ((latest.media_urls as string[])[0] ?? null) : null
    }
  }

  // Append after existing highlights.
  const { data: last, error: lastErr } = await supabaseAdmin.from('community_story_highlights')
    .select('display_order').eq('business_id', r.bid).order('display_order', { ascending: false }).limit(1).maybeSingle()
  // FIX-SWEEP-A P13 — a failed read used to put the new highlight first (order 0), not last.
  if (lastErr) return NextResponse.json({ error: lastErr.message }, { status: 500 })
  const displayOrder = ((last?.display_order as number) ?? -1) + 1

  const { data, error } = await supabaseAdmin.from('community_story_highlights')
    .insert({ business_id: r.bid, title, cover_url: coverUrl, post_ids: postIds, display_order: displayOrder })
    .select('id, title, cover_url, post_ids, display_order, created_at').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ highlight: data }, { status: 201 })
}

async function _DELETE(req: Request) {
  const r = await resolveOwner()
  if ('error' in r) return r.error
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  // Scoped to the owner's business — cannot delete another business's highlight.
  // FIX-SWEEP-A P13 — check only (same delete, same scope): a rejected delete used to report ok.
  const { error } = await supabaseAdmin.from('community_story_highlights').delete().eq('id', id).eq('business_id', r.bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('community/owner/highlights:get', _GET)
export const POST = withErrorCapture('community/owner/highlights:post', _POST)
export const DELETE = withErrorCapture('community/owner/highlights:delete', _DELETE)
