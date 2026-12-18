export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, zNumeric, zFlag } from '@/lib/api/validate'

// M21 — receipt template edits. The handler keeps its own 'No valid fields to update'.
const ReceiptTemplatePatchBody = z.object({
  template_name: zNumeric.nullish(),
  width_mm: zNumeric.nullish(),
  header_text: z.string().nullish(),
  footer_text: z.string().nullish(),
  logo_url: z.string().nullish(),
  show_tax_breakdown: zFlag.nullish(),
  show_qr_code: zFlag.nullish(),
  show_loyalty_balance: zFlag.nullish(),
  paper_cut_mode: z.string().nullish(),
  outlet_id: zId.nullish(),
  elements: z.unknown(),
  is_default: zFlag.nullish(),
  type: z.string().nullish(),
  for_type: z.string().nullish(),
  name: zNumeric.nullish(),
  // LIVE-REPAIR-5 B11 — the receipt designer saves these (live columns on pos_receipt_templates).
  canvas_width: zNumeric.nullish(),
  canvas_height: zNumeric.nullish(),
  background_color: z.string().nullish(),
  components: z.unknown(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 })
  const { data, error } = await supabase.from('pos_receipt_templates')
    .select('*').eq('id', params.id).eq('business_id', bid).single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ template: data })
}

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 })
  const parsed = await validateBody(req, ReceiptTemplatePatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const update: Record<string, unknown> = {}
  if (body.template_name    !== undefined) update.template_name    = String(body.template_name)
  if (body.width_mm         !== undefined && [58, 76, 80, 112].includes(Number(body.width_mm))) update.width_mm = Number(body.width_mm)
  if (body.header_text      !== undefined) update.header_text      = body.header_text
  if (body.footer_text      !== undefined) update.footer_text      = body.footer_text
  if (body.logo_url         !== undefined) update.logo_url         = body.logo_url
  if (body.show_tax_breakdown !== undefined) update.show_tax_breakdown = Boolean(body.show_tax_breakdown)
  if (body.show_qr_code     !== undefined) update.show_qr_code     = Boolean(body.show_qr_code)
  if (body.show_loyalty_balance !== undefined) update.show_loyalty_balance = Boolean(body.show_loyalty_balance)
  if (body.paper_cut_mode   !== undefined && ['full', 'partial', 'none'].includes(body.paper_cut_mode as string)) update.paper_cut_mode = body.paper_cut_mode
  if (body.outlet_id        !== undefined) update.outlet_id        = body.outlet_id
  if (body.elements         !== undefined) update.elements         = body.elements
  if (body.is_default       !== undefined) update.is_default       = Boolean(body.is_default)
  if (body.type             !== undefined) update.type             = body.type
  if (body.for_type         !== undefined) update.for_type         = body.for_type
  if (body.name             !== undefined) update.template_name    = String(body.name)
  if (body.canvas_width  != null && Number.isFinite(Number(body.canvas_width)))  update.canvas_width  = Math.round(Number(body.canvas_width))
  if (body.canvas_height != null && Number.isFinite(Number(body.canvas_height))) update.canvas_height = Math.round(Number(body.canvas_height))
  if (body.background_color !== undefined) update.background_color = body.background_color
  if (body.components       !== undefined) update.components       = body.components
  if (Object.keys(update).length === 0) return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 })
  const { data, error } = await supabase.from('pos_receipt_templates').update(update).eq('id', params.id).eq('business_id', bid).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ template: data })
}

async function _DELETE(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 })
  const { error } = await supabase.from('pos_receipt_templates').delete().eq('id', params.id).eq('business_id', bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const PATCH = withErrorCapture('pos/receipt-templates/[id]', _PATCH)
export const DELETE = withErrorCapture('pos/receipt-templates/[id]', _DELETE)
export const GET = withErrorCapture('pos/receipt-templates/[id]', _GET)
