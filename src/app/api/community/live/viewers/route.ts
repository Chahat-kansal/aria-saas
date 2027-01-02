export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { userCanUseBusiness } from '@/lib/auth/get-bid'
import { limit } from '@/lib/rate-limit'
import { z } from 'zod'
import { validateBody, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ stream_id: z.string().optional() }).passthrough()

// M21 B6 — presence sync posts the current viewer count.
const ViewersBody = z.object({ count: zNumeric.nullish() }).passthrough()

// REPAIR-6 P1 — a viewer count is a presence tally, not a free-form number. No live stream is near this.
const MAX_VIEWER_COUNT = 100_000

export async function GET(req: Request) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const streamId = searchParams.get('stream_id')
  if (!streamId) return NextResponse.json({ count: 0 })

  const { data } = await supabaseAdmin
    .from('community_live_streams')
    .select('viewer_count')
    .eq('id', streamId)
    .maybeSingle()

  return NextResponse.json({ count: (data as { viewer_count: number } | null)?.viewer_count ?? 0 })
}

// Called by presence sync to update DB count.
//
// REPAIR-6 P1 — this used to accept ANY caller: no session, no ownership check, any number, so anyone
// holding a stream id could set viewer_count / peak_viewers on any active stream (and peak_viewers was
// overwritten, so it could also go DOWN). Now: a signed-in user who can use the stream's business (the
// broadcaster's side, the only side that legitimately reports the tally), a per-stream rate limit, a
// bounded non-negative integer, and peak_viewers only ever rises. Every read/write error is read
// (RULE 7). The success body is unchanged: { ok: true }.
export async function POST(req: Request) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const streamId = searchParams.get('stream_id')
  if (!streamId) return NextResponse.json({ ok: false })

  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })

  const bodyParse = await validateBody(req, ViewersBody)
  if ('error' in bodyParse) return bodyParse.error
  const raw = Number((bodyParse.data as { count?: number | null }).count)
  if (!Number.isInteger(raw) || raw < 0 || raw > MAX_VIEWER_COUNT) {
    return NextResponse.json({ ok: false, error: 'count must be a whole number of viewers' }, { status: 400 })
  }
  const count = raw

  const { data: stream, error: streamErr } = await supabaseAdmin
    .from('community_live_streams')
    .select('id, business_id, peak_viewers')
    .eq('id', streamId)
    .eq('status', 'active')
    .maybeSingle()
  if (streamErr) return NextResponse.json({ ok: false, error: streamErr.message }, { status: 500 })
  if (!stream) return NextResponse.json({ ok: false, error: 'Stream not active' }, { status: 404 })

  const s = stream as { id: string; business_id: string | null; peak_viewers: number | null }
  if (!s.business_id || !(await userCanUseBusiness(user.id, s.business_id))) {
    return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 })
  }

  // Presence sync fires on joins/leaves; 30 a minute per stream is far above any honest cadence.
  const rl = await limit(`live-viewers:${streamId}`, { requests: 30, window: '1 m', whenDown: 'allow' })
  if (!rl.ok) {
    return NextResponse.json({ ok: false, error: 'Too many updates' }, { status: 429, headers: { 'Retry-After': String(rl.retryAfter || 60) } })
  }

  const peak = Math.max(Number(s.peak_viewers) || 0, count)
  const { error: updErr } = await supabaseAdmin.from('community_live_streams')
    .update({ viewer_count: count, peak_viewers: peak })
    .eq('id', streamId)
    .eq('status', 'active')
  if (updErr) return NextResponse.json({ ok: false, error: updErr.message }, { status: 500 })

  return NextResponse.json({ ok: true })
}
