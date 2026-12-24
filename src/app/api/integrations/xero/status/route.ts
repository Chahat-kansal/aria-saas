export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id')
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz } = await supabase
    .from('businesses')
    .select('id, xero_access_token, xero_connected_at, xero_token_expires_at, xero_auto_sync')
    .eq('id', business_id)
    .eq('user_id', user.id)
    .single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const connected = !!biz.xero_access_token
  const token_expired = connected && biz.xero_token_expires_at
    ? new Date(biz.xero_token_expires_at as string) < new Date()
    : false

  const [{ data: queuePending }, { data: queueHistory }, { data: previews }] = await Promise.all([
    supabaseAdmin
      .from('xero_sync_queue')
      .select('id, sync_date, status, line_items, total_sales, total_gst, total_refunds, payment_breakdown, prepared_at, notes')
      .eq('business_id', business_id)
      .eq('status', 'pending_review')
      .order('sync_date', { ascending: false })
      .limit(5),
    supabaseAdmin
      .from('xero_sync_queue')
      .select('id, sync_date, status, total_sales, total_gst, sent_at, xero_invoice_id')
      .eq('business_id', business_id)
      .neq('status', 'pending_review')
      .order('sync_date', { ascending: false })
      .limit(30),
    supabaseAdmin
      .from('xero_sync_previews')
      .select('id, date, status, payload, synced_at, xero_journal_id, created_at')
      .eq('business_id', business_id)
      .order('date', { ascending: false })
      .limit(30),
  ])

  return NextResponse.json({
    connected,
    token_expired,
    connected_at: biz.xero_connected_at,
    auto_sync: biz.xero_auto_sync ?? false,
    pending: queuePending ?? [],
    history: queueHistory ?? [],
    previews: previews ?? [],
  })
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id')
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz } = await supabase
    .from('businesses')
    .select('id')
    .eq('id', business_id)
    .eq('user_id', user.id)
    .single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  must(await supabaseAdmin.from('businesses').update({
    xero_access_token: null,
    xero_refresh_token: null,
    xero_tenant_id: null,
    xero_connected_at: null,
    xero_token_expires_at: null,
  }).eq('id', biz.id), 'businesses update')

  return NextResponse.json({ ok: true })
}

export const GET    = withErrorCapture('integrations/xero/status', _GET)
export const DELETE = withErrorCapture('integrations/xero/status', _DELETE)
