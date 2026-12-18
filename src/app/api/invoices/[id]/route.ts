export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { markBriefingStale } from '@/lib/aria/briefing-invalidate'
import { z } from 'zod'
import { validateOptionalBody, zFlag } from '@/lib/api/validate'

// M21 — the invoice fields an owner may change. Only the keys actually sent are written.
const UpdateInvoiceBody = z.object({
  status: z.string().nullish(),
  sent_at: z.string().nullish(),
  paid_at: z.string().nullish(),
  send_method: z.string().nullish(),
  pdf_url: z.string().nullish(),
  notes: z.string().nullish(),
  due_date: z.string().nullish(),
  auto_reminders: zFlag.nullish(),
}).passthrough()

type Params = { params: { id: string } }

async function _GET(req: Request, { params }: Params) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: inv } = await supabaseAdmin.from('invoices').select('*').eq('id', params.id).maybeSingle()
  if (!inv) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', inv.business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: lines } = await supabaseAdmin
    .from('invoice_line_items').select('*').eq('invoice_id', params.id).order('position')

  return NextResponse.json({ invoice: inv, lines: lines ?? [] })
}

async function _PATCH(req: Request, { params }: Params) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: inv } = await supabaseAdmin.from('invoices').select('id, business_id').eq('id', params.id).maybeSingle()
  if (!inv) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', inv.business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, UpdateInvoiceBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const allowed = ['status', 'sent_at', 'paid_at', 'send_method', 'pdf_url', 'notes', 'due_date', 'auto_reminders']
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  for (const k of allowed) if (k in body) update[k] = body[k]

  const { data, error } = await supabaseAdmin.from('invoices').update(update).eq('id', params.id).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  if ('status' in body) {
    markBriefingStale(inv.business_id).catch(() => {})
  }

  return NextResponse.json({ invoice: data })
}

export const GET   = withErrorCapture('invoices/[id]', _GET)
export const PATCH = withErrorCapture('invoices/[id]', _PATCH)
