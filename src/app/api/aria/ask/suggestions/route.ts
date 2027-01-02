export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { repeatedRoutineSuggestion } from '@/lib/aria/ask/repeated-routine'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { generateSuggestions } from '@/lib/aria/ask/suggestions'
import { getBid } from '@/lib/auth/get-bid'


async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ suggestions: [] }, { status: 401 })

  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ suggestions: [] })

  // GAPS-1 (#43) — a question asked again and again is offered first, as a standing job or a small tool.
  const [made, again] = await Promise.all([
    generateSuggestions(bid),
    resolveBusinessTimezone(bid).then(tz => repeatedRoutineSuggestion(bid, tz)).catch(e => { console.error('[suggestions] repeated routine failed:', (e as Error).message); return null }),
  ])
  const suggestions = again ? [again, ...made.filter(x => x !== again)].slice(0, 4) : made
  return NextResponse.json({ suggestions })
}

export const GET = withErrorCapture('aria/ask/suggestions', _GET)
