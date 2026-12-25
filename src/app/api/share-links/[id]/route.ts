export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zFlag } from '@/lib/api/validate'

// M21 — switching one share link on or off.
const ShareLinkPatchBody = z.object({
  is_active: zFlag.nullish(),
}).passthrough()

async function verifyOwnership(linkId: string, userId: string) {
  const { data: link } = await supabaseAdmin
    .from('dashboard_share_links').select('id, business_id')
    .eq('id', linkId).maybeSingle()
  if (!link) return null

  const supabase = createServerSupabaseClient()
  const { data: biz } = await supabase.from('businesses').select('id')
    .eq('id', link.business_id as string).eq('user_id', userId).maybeSingle()
  return biz ? link : null
}

async function _DELETE(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const link = await verifyOwnership(params.id, user.id)
  if (!link) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  must(await supabaseAdmin.from('dashboard_share_links').update({ is_active: false }).eq('id', params.id), 'dashboard_share_links update')
  return NextResponse.json({ ok: true })
}

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const link = await verifyOwnership(params.id, user.id)
  if (!link) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, ShareLinkPatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  must(await supabaseAdmin.from('dashboard_share_links').update({ is_active: body.is_active }).eq('id', params.id), 'dashboard_share_links update')
  return NextResponse.json({ ok: true })
}

export const DELETE = withErrorCapture('share-links/[id]', _DELETE)
export const PATCH = withErrorCapture('share-links/[id]', _PATCH)
