export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { logAICallSafe } from '@/lib/aria/log-ai-call'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { checkRateLimit } from '@/lib/rate-limit'
import { getBid } from '@/lib/auth/get-bid'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — a parse-failure report: the raw artifact tag and its type, both text.
const ArtifactParseFailureBody = z.object({
  raw: z.string().nullish(),
  type: z.string().nullish(),
}).passthrough()

export async function POST(req: Request) {
  try {
    const supabase = createServerSupabaseClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const bid = await getBid(supabase, user.id)
    if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 401 })

    const rl = await checkRateLimit('standard', user.id)
    if (!rl.ok) {
      const retryAfter = Math.max(1, Math.ceil((rl.reset - Date.now()) / 1000))
      return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429, headers: { 'Retry-After': String(retryAfter) } })
    }

    const parsed = await validateOptionalBody(req, ArtifactParseFailureBody)
    if ('error' in parsed) return parsed.error
    const { raw, type } = parsed.data
    const saved = await logAICallSafe({
      business_id: bid,
      agent_key: 'artifact_parse_failure',
      provider: 'other',
      role: 'other',
      model_id: 'parser',
      success: false,
      error_message: `Failed to parse ${type ?? 'unknown'} artifact`,
      request_summary: ('[' + (type ?? 'unknown') + '] ' + (raw ?? '')).slice(0, 200),
    })
    return NextResponse.json({ ok: saved })
  } catch {
    return NextResponse.json({ ok: false })
  }
}
