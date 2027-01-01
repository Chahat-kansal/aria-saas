export const dynamic = 'force-dynamic'

import { allRows } from '@/lib/pos/read-all'
import { toE164AU } from '@/lib/phone'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'

const SEGMENTS = ['champions','loyal','regular','new','at_risk','hibernating','never_returned','needs_attention'] as const

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: uab } = await supabaseAdmin
    .from('user_active_business')
    .select('business_id')
    .eq('user_id', user.id)
    .maybeSingle()
  const bid = uab?.business_id
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  // supabaseAdmin bypasses RLS — pos_customers has RLS with no policies, user client returns 0 rows
  const { data: customers, error } = await allRows(supabaseAdmin
    .from('pos_customers')
    .select('id,segment,marketing_consent,sms_consent,phone')
    .eq('business_id', bid).is('deleted_at', null).is('merged_into', null).order('id'))
  if (error) return NextResponse.json({ error: 'The customers could not be read' }, { status: 500 })

  const counts: Record<string, number> = { all: 0 }
  for (const seg of SEGMENTS) counts[seg] = 0

  for (const c of customers ?? []) {
    const cu = c as Record<string, unknown>
    // REACH-1 — the same people a text campaign reaches. It counted people with only an email, and people who agreed to email alone.
    if (!cu.marketing_consent || !cu.sms_consent) continue
    if (!/^\+61[45]/.test(toE164AU(cu.phone as string | null) ?? '')) continue
    counts.all++
    const seg = cu.segment as string | null
    if (seg && seg in counts) counts[seg]++
  }

  return NextResponse.json({ counts, business_id: bid })
}

export const GET = withErrorCapture('marketing/audience-counts', _GET)
