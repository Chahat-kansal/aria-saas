export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ outlet_id: z.string().optional() }).passthrough()

// M21 — a receipt template. The handler picks, defaults and checks each field itself.
const ReceiptTemplateBody = z.object({
  template_name: z.unknown(),
  name: z.unknown(),
  width_mm: z.unknown(),
  header_text: z.unknown(),
  footer_text: z.unknown(),
  logo_url: z.unknown(),
  show_tax_breakdown: z.unknown(),
  show_qr_code: z.unknown(),
  show_loyalty_balance: z.unknown(),
  paper_cut_mode: z.unknown(),
  type: z.unknown(),
  for_type: z.unknown(),
  is_default: z.unknown(),
  elements: z.unknown(),
  outlet_id: z.unknown(),
  canvas_width: z.unknown(),
  canvas_height: z.unknown(),
  background_color: z.unknown(),
  components: z.unknown(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 })
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const outletId = searchParams.get('outlet_id')
  let query = supabase.from('pos_receipt_templates').select('*').eq('business_id', bid).order('created_at', { ascending: false })
  if (outletId) query = query.eq('outlet_id', outletId)
  const { data, error } = await query
  if (error?.code === '42P01') return NextResponse.json({ templates: [] })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ templates: data || [] })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 })
  const parsed = await validateBody(req, ReceiptTemplateBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const tname = String(body.template_name ?? body.name ?? 'Default')
  const payload: Record<string, unknown> = {
    business_id: bid,
    name: tname,           // required NOT NULL in original schema
    template_name: tname,  // used by canvas editor
    width_mm: [58, 76, 80, 112].includes(Number(body.width_mm)) ? Number(body.width_mm) : 80,
    header_text: body.header_text ?? null,
    footer_text: body.footer_text ?? null,
    logo_url: body.logo_url ?? null,
    show_tax_breakdown: body.show_tax_breakdown ?? false,
    show_qr_code: body.show_qr_code ?? false,
    show_loyalty_balance: body.show_loyalty_balance ?? false,
    paper_cut_mode: ['full', 'partial', 'none'].includes(body.paper_cut_mode as string) ? body.paper_cut_mode : 'partial',
    type: body.type === 'email' ? 'email' : 'normal', // the only two the table allows; 'standard' was refused
    for_type: body.for_type ?? 'sale',
    is_default: body.is_default ?? false,
    elements: body.elements ?? [],
  }
  if (body.outlet_id) payload.outlet_id = body.outlet_id
  // LIVE-REPAIR-5 B11 — designer fields, stored when sent (otherwise the column defaults apply).
  if (body.canvas_width  != null && Number.isFinite(Number(body.canvas_width)))  payload.canvas_width  = Math.round(Number(body.canvas_width))
  if (body.canvas_height != null && Number.isFinite(Number(body.canvas_height))) payload.canvas_height = Math.round(Number(body.canvas_height))
  if (typeof body.background_color === 'string') payload.background_color = body.background_color
  if (body.components !== undefined) payload.components = body.components
  const { data, error } = await supabase.from('pos_receipt_templates').insert(payload).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ template: data }, { status: 201 })
}

export const GET = withErrorCapture('pos/receipt-templates', _GET)
export const POST = withErrorCapture('pos/receipt-templates', _POST)
