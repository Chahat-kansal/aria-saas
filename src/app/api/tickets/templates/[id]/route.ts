export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag, zNumeric } from '@/lib/api/validate'

// LIVE-REPAIR-3 B1 — the update used to spread the whole body, so a request could rewrite
// business_id / id / created_at. The writable list is the pos_shelf_ticket_templates columns from
// src/types/database.types.ts minus id, business_id, created_at and updated_at (set below), so every
// non-protected design column stays writable (RULE 0). Unknown keys pass validation and are not written.
const TEMPLATE_STRING_FIELDS = [
  'accent_color', 'background_color', 'band_color', 'band_label', 'band_text_color', 'layout',
  'name', 'paper_type', 'price_color', 'text_color', 'ticket_type',
] as const
const TEMPLATE_NUMBER_FIELDS = ['corner_radius', 'font_size_name', 'font_size_price', 'height_mm', 'width_mm'] as const
const TEMPLATE_FLAG_FIELDS = [
  'is_default', 'show_barcode', 'show_description', 'show_logo', 'show_member_price',
  'show_multibuy', 'show_name', 'show_per_unit', 'show_price', 'show_promo_band',
  'show_save_badge', 'show_sku', 'show_valid_date', 'show_was_price',
] as const
const TEMPLATE_FIELDS = [
  ...TEMPLATE_STRING_FIELDS, ...TEMPLATE_NUMBER_FIELDS, ...TEMPLATE_FLAG_FIELDS, 'canvas_elements',
] as const
const TemplatePutBody = z.object({
  ...Object.fromEntries(TEMPLATE_STRING_FIELDS.map(k => [k, z.string().nullish()])),
  ...Object.fromEntries(TEMPLATE_NUMBER_FIELDS.map(k => [k, zNumeric.nullish()])),
  ...Object.fromEntries(TEMPLATE_FLAG_FIELDS.map(k => [k, zFlag.nullish()])),
  canvas_elements: z.unknown().optional(),
}).passthrough()

type Params = { params: Promise<{ id: string }> | { id: string } }

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _PUT(req: Request, { params }: Params) {
  const { id } = 'then' in params ? await params : params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })
  const parsed = await validateBody(req, TemplatePutBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data as Record<string, unknown>
  const update: Record<string, unknown> = {}
  for (const k of TEMPLATE_FIELDS) if (k in body) update[k] = body[k]
  const { data, error } = await supabaseAdmin.from('pos_shelf_ticket_templates')
    .update({ ...update, updated_at: new Date().toISOString() })
    .eq('id', id).eq('business_id', bid)
    .select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // One default per business — unset the others.
  if (body.is_default === true) {
    // LIVE-REPAIR-3 — this error used to be discarded, leaving two defaults with a 200.
    const { error: resetErr } = await supabaseAdmin.from('pos_shelf_ticket_templates').update({ is_default: false }).eq('business_id', bid).neq('id', id)
    if (resetErr) return NextResponse.json({ error: resetErr.message }, { status: 500 })
  }
  return NextResponse.json({ template: data })
}

async function _DELETE(_req: Request, { params }: Params) {
  const { id } = 'then' in params ? await params : params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })
  const { error } = await supabaseAdmin.from('pos_shelf_ticket_templates')
    .delete().eq('id', id).eq('business_id', bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const PUT = withErrorCapture('tickets/templates/[id]', _PUT)
export const DELETE = withErrorCapture('tickets/templates/[id]', _DELETE)
