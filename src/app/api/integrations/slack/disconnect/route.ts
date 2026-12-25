export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { disconnectSlack } from '@/lib/integrations/slack'
import { z } from 'zod'
import { validateOptionalBody, zId } from '@/lib/api/validate'

// M21 B6 — owner disconnects Slack.
const SlackDisconnectBody = z.object({ business_id: zId.nullish() }).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bodyParse = await validateOptionalBody(req, SlackDisconnectBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as { business_id?: string }
  const businessId = body.business_id

  if (!businessId) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', businessId).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // CONNECTOR-VAULT-1a — clear the encrypted vault row; the old plaintext column is left in place
  // (unused going forward) rather than dropped in this pass.
  await disconnectSlack(businessId)

  must(await supabaseAdmin.from('businesses').update({
    slack_access_token: null,
    slack_team_id: null,
    slack_team_name: null,
    slack_channel_id: null,
    slack_channel_name: null,
    slack_connected: false,
    slack_briefing_enabled: false,
  }).eq('id', businessId), 'businesses update')

  return NextResponse.json({ ok: true })
}

export const POST = withErrorCapture('integrations/slack/disconnect', _POST)
