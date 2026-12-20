export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ stream_id: z.string().optional() }).passthrough()

export async function GET(req: Request) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const streamId = searchParams.get('stream_id')
  if (!streamId) return NextResponse.json({ error: 'stream_id required' }, { status: 400 })

  const { data } = await supabaseAdmin
    .from('community_live_streams')
    .select('id,title,status,cf_playback_hls,started_at,businesses(name,logo_url)')
    .eq('id', streamId)
    .maybeSingle()

  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ stream: data })
}
