export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { repeatedRoutineSuggestion } from '@/lib/aria/ask/repeated-routine'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { generateSuggestions } from '@/lib/aria/ask/suggestions'

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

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
