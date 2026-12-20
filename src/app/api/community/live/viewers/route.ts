export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { z } from 'zod'
import { validateBody, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ stream_id: z.string().optional() }).passthrough()

// M21 B6 — presence sync posts the current viewer count.
const ViewersBody = z.object({ count: zNumeric.nullish() }).passthrough()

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

// Called by presence sync to update DB count
export async function POST(req: Request) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const streamId = searchParams.get('stream_id')
  if (!streamId) return NextResponse.json({ ok: false })

  const bodyParse = await validateBody(req, ViewersBody)
  if ('error' in bodyParse) return bodyParse.error
  const { count } = bodyParse.data as { count: number }
  await supabaseAdmin.from('community_live_streams')
    .update({ viewer_count: count, peak_viewers: count })
    .eq('id', streamId)
    .eq('status', 'active')

  return NextResponse.json({ ok: true })
}
