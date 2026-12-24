export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zId, zFlag } from '@/lib/api/validate'

// M21 B6 — owner turns Xero auto-sync on/off.
const XeroAutoSyncBody = z.object({ business_id: zId.nullish(), enabled: zFlag.nullish() }).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bodyParse = await validateOptionalBody(req, XeroAutoSyncBody)
  if ('error' in bodyParse) return bodyParse.error
  const { business_id, enabled } = bodyParse.data as { business_id?: string; enabled?: boolean }
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz } = await supabase
    .from('businesses')
    .select('id')
    .eq('id', business_id)
    .eq('user_id', user.id)
    .single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  must(await supabaseAdmin.from('businesses').update({ xero_auto_sync: !!enabled }).eq('id', biz.id), 'businesses update')

  return NextResponse.json({ ok: true, auto_sync: !!enabled })
}

export const POST = withErrorCapture('integrations/xero/auto-sync', _POST)
