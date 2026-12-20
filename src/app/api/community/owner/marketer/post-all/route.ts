export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 90

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { resolveOwnerBusinessId as getBid } from '@/lib/community/resolveOwnerBusinessId'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { crossPost, type ChannelKey } from '@/lib/community/cross-post'
import { z } from 'zod'
import { validateOptionalBody, zId } from '@/lib/api/validate'

// M21 B6 — owner posts all approved marketing drafts (optionally one plan run or a list of ids).
const PostAllBody = z.object({ plan_run_id: zId.nullish(), ids: z.array(zId).nullish() }).passthrough()


// POST — bulk-publish every approved draft (optionally limited to one plan_run_id)
async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const bodyParse = await validateOptionalBody(req, PostAllBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as { plan_run_id?: string; ids?: string[] }

  let q = supabaseAdmin.from('aria_marketing_drafts')
    .select('id, post_type, draft_title, draft_body, draft_hashtags, channels')
    .eq('business_id', bid).eq('status', 'approved')
  if (body.plan_run_id) q = q.eq('plan_run_id', body.plan_run_id)
  if (Array.isArray(body.ids) && body.ids.length > 0) q = q.in('id', body.ids)

  const { data: drafts, error: draftsErr } = await q
  // FIX-SWEEP-A P13 (RULE 7) — a failed read is not "nothing approved to post".
  if (draftsErr) return NextResponse.json({ error: draftsErr.message }, { status: 500 })
  type Row = { id: string; post_type: string; draft_title: string | null; draft_body: string; draft_hashtags: string[]; channels: string[] }
  const list = (drafts ?? []) as Row[]
  if (list.length === 0) return NextResponse.json({ posted: 0, results: [] })

  const origin = new URL(req.url).origin
  const cookie = req.headers.get('cookie') ?? ''
  type AggregatedResult = { draft_id: string; channels: Array<{ channel: ChannelKey; ok: boolean; error?: string; id?: string | null; label: string }>; status_saved?: boolean }
  const out: AggregatedResult[] = []

  for (const d of list) {
    const channels = (d.channels ?? ['community']).filter((c): c is ChannelKey => ['community', 'instagram', 'facebook', 'google_business'].includes(c))
    const { results, any_ok } = await crossPost(
      supabase, user.id,
      {
        business_id: bid,
        post_type: d.post_type,
        title: d.draft_title,
        body: d.draft_body,
        hashtags: d.draft_hashtags ?? [],
        is_story: d.post_type === 'story',
      },
      channels,
      { reqOrigin: origin, cookieHeader: cookie },
    )

    // FIX-SWEEP-A P13 (RULE 7) — if the 'posted' mark is not saved, the draft stays 'approved' and the
    // next post-all publishes it AGAIN. The error is now read, logged, and reported per draft
    // (`status_saved: false`, additive) so the surface can say so.
    let statusSaved: boolean | undefined
    if (any_ok) {
      const communityResult = results.find(r => r.channel === 'community' && r.ok)
      const { error: markErr } = await supabaseAdmin.from('aria_marketing_drafts').update({
        status: 'posted',
        community_post_id: communityResult?.id ?? null,
        social_post_ids: results.filter(r => r.channel !== 'community' && r.ok).map(r => ({ channel: r.channel, id: r.id })),
        posted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq('id', d.id).eq('business_id', bid)
      statusSaved = !markErr
      if (markErr) console.error('[marketer/post-all] draft', d.id, 'was posted but NOT marked posted — it could post again:', markErr.message)
    }
    out.push({ draft_id: d.id, channels: results, ...(statusSaved === false ? { status_saved: false } : {}) })
  }

  return NextResponse.json({ posted: out.length, results: out })
}

export const POST = withErrorCapture('community/owner/marketer/post-all', _POST)
