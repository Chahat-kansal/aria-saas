export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { overallAeoScore } from '@/lib/agents/customer-acquisition-agent'

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const [profileRes, contentRes, aeoRes] = await Promise.all([
    supabaseAdmin.from('business_aeo_profiles').select('*').eq('business_id', biz.id).maybeSingle(),
    supabaseAdmin.from('aeo_content_pieces').select('*').eq('business_id', biz.id).order('created_at', { ascending: false }).limit(20),
    supabaseAdmin.from('aeo_snapshots').select('query:query_used,appeared,recommendations,checked_at').eq('business_id', biz.id).order('checked_at', { ascending: false }).limit(20).then(r => r, () => ({ data: null })),
  ])

  return NextResponse.json({
    // The table keeps the three parts; the overall score is worked out from them with the agent's own weights.
    profile: profileRes.data ? { ...profileRes.data, overall_aeo_score: overallAeoScore(profileRes.data) } : null,
    // The screen hides a piece once it has a published_at; the table only keeps published yes/no.
    content: (contentRes.data ?? []).map(c => ({ ...c, published_at: c.published ? c.created_at : null })),
    aeo_snapshots: aeoRes.data ?? [],
  })
}

export const GET = withErrorCapture('agents/acquisition/profile', _GET)
