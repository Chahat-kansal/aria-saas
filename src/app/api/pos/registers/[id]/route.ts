export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag } from '@/lib/api/validate'

// M21 — a register's name and on/off switch.
const RegisterPatchBody = z.object({
  name: z.string().nullish(),
  is_active: zFlag.nullish(),
}).passthrough()

async function _PATCH(req: Request, { params }: { params: { id: string } }, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, RegisterPatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const update: Record<string, unknown> = {}
  if (body.name !== undefined) update.name = String(body.name).trim()
  if (body.is_active !== undefined) update.is_active = Boolean(body.is_active)
  const { data, error } = await supabase.from('pos_registers').update(update).eq('id', params.id).eq('business_id', bid).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ register: data })
}

async function _DELETE(_req: Request, { params }: { params: { id: string } }, { supabase, businessId: bid }: BusinessContext) {
  const { error } = await supabase.from('pos_registers').delete().eq('id', params.id).eq('business_id', bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const PATCH = withBusinessContext('pos/registers/[id]', _PATCH)
export const DELETE = withBusinessContext('pos/registers/[id]', _DELETE)
