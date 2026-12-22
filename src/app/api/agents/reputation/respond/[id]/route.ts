export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — approve, edit or skip a drafted review reply. The handler keeps its own messages.
const RespondBody = z.object({
  action: z.string().nullish(),
  edited_text: z.string().nullish(),
}).passthrough()

async function _POST(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, RespondBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  if (!body?.action) return NextResponse.json({ error: 'action required' }, { status: 400 })

  const { data: review } = await supabaseAdmin
    .from('business_reviews')
    .select('id,is_crisis,response_text')
    .eq('id', params.id)
    .eq('business_id', biz.id)
    .maybeSingle()
  if (!review) return NextResponse.json({ error: 'Review not found' }, { status: 404 })
  if (review.is_crisis) return NextResponse.json({ error: 'Crisis reviews require manual handling' }, { status: 422 })

  if (body.action === 'skip') {
    const { error: skipErr } = await supabaseAdmin.from('business_reviews').update({ response_status: 'skipped' }).eq('id', params.id)
    if (skipErr) return NextResponse.json({ error: skipErr.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'approve' || body.action === 'edit') {
    const responseText = body.edited_text ?? review.response_text
    const { error: postErr } = await supabaseAdmin.from('business_reviews').update({
      response_status: 'posted',
      response_text: responseText,
      responded_at: new Date().toISOString(),
      response_drafted_by: body.action === 'edit' ? 'owner' : 'agent',
    }).eq('id', params.id)
    if (postErr) return NextResponse.json({ error: postErr.message }, { status: 500 })
    // Note: actual Google posting requires OAuth — shows as posted for copy-paste workflow
    return NextResponse.json({ ok: true, response_text: responseText })
  }

  return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
}

export const POST = withErrorCapture('agents/reputation/respond/[id]', _POST)
