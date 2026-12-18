export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zNumeric } from '@/lib/api/validate'

// M21 — a KDS station edit. The handler applies only the fields of the right type.
const KdsStationPatchBody = z.object({
  display_name: z.string().nullish(),
  description: z.string().nullish(),
  sound_enabled: z.boolean().nullish(),
  show_modifiers: z.boolean().nullish(),
  show_allergens: z.boolean().nullish(),
  is_active: z.boolean().nullish(),
  sort_order: zNumeric.nullish(),
  auto_recall_threshold_seconds: zNumeric.nullish(),
}).passthrough()

async function _PATCH(req: Request, { params }: { params: { id: string } }, { supabase, businessId: bid }: BusinessContext) {
  const { data: existing } = await supabase.from('pos_kds_stations').select('id, business_id').eq('id', params.id).maybeSingle()
  if (!existing || existing.business_id !== bid) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, KdsStationPatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (typeof body.display_name === 'string') update.display_name = body.display_name.slice(0, 100)
  if (typeof body.description === 'string' || body.description === null) update.description = body.description
  if (typeof body.sound_enabled === 'boolean') update.sound_enabled = body.sound_enabled
  if (typeof body.show_modifiers === 'boolean') update.show_modifiers = body.show_modifiers
  if (typeof body.show_allergens === 'boolean') update.show_allergens = body.show_allergens
  if (typeof body.is_active === 'boolean') update.is_active = body.is_active
  if (body.sort_order !== undefined) update.sort_order = Number(body.sort_order) || 0
  if (body.auto_recall_threshold_seconds !== undefined) update.auto_recall_threshold_seconds = Number(body.auto_recall_threshold_seconds) || 60

  const { data, error } = await supabase.from('pos_kds_stations').update(update).eq('id', params.id).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ station: data })
}

async function _DELETE(_req: Request, { params }: { params: { id: string } }, { supabase, businessId: bid }: BusinessContext) {
  const { data: existing } = await supabase.from('pos_kds_stations').select('id, business_id').eq('id', params.id).maybeSingle()
  if (!existing || existing.business_id !== bid) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { error } = await supabase.from('pos_kds_stations').update({ is_active: false, updated_at: new Date().toISOString() }).eq('id', params.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const PATCH = withBusinessContext('pos/kds/stations/[id]', _PATCH)
export const DELETE = withBusinessContext('pos/kds/stations/[id]', _DELETE)
