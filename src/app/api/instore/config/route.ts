export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag } from '@/lib/api/validate'

// M21 — the in-store kiosk settings (the page sends the whole config row). The handler keeps its own allow-list and messages.
const KioskConfigBody = z.object({
  kiosk_name: z.string().nullish(),
  greeting: z.string().nullish(),
  personality: z.string().nullish(),
  voice_enabled: zFlag.nullish(),
  loyalty_enabled: zFlag.nullish(),
  recipe_suggestions: zFlag.nullish(),
  enabled: zFlag.nullish(),
  scan_and_go_enabled: zFlag.nullish(),
}).passthrough()

async function _GET(_req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  let { data: config } = await supabaseAdmin.from('instore_kiosk_configs').select('*').eq('business_id', bid).maybeSingle()
  if (!config) {
    const { data: created, error: createErr } = await supabaseAdmin.from('instore_kiosk_configs').insert({ business_id: bid }).select('*').single()
    if (createErr) return NextResponse.json({ error: createErr.message }, { status: 500 })
    config = created
  }
  return NextResponse.json({ config, business_id: bid })
}

async function _POST(req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, KioskConfigBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const SAFE = ['kiosk_name', 'greeting', 'personality', 'voice_enabled', 'loyalty_enabled', 'recipe_suggestions', 'enabled', 'scan_and_go_enabled'] as const
  const patch: Record<string, unknown> = {}
  for (const k of SAFE) if (k in body) patch[k] = body[k]

  if (patch.personality && !['friendly', 'witty', 'professional'].includes(String(patch.personality))) {
    return NextResponse.json({ error: 'Invalid personality' }, { status: 400 })
  }

  // LIVE-REPAIR-4 C3 — a failed read must not fall through to a second insert, and a failed write
  // must not answer ok:true.
  const { data: existing, error: existingErr } = await supabaseAdmin.from('instore_kiosk_configs').select('id').eq('business_id', bid).maybeSingle()
  if (existingErr) return NextResponse.json({ error: existingErr.message }, { status: 500 })
  const { error: writeErr } = existing
    ? await supabaseAdmin.from('instore_kiosk_configs').update(patch).eq('business_id', bid)
    : await supabaseAdmin.from('instore_kiosk_configs').insert({ business_id: bid, ...patch })
  if (writeErr) return NextResponse.json({ error: writeErr.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withBusinessContext('instore/config', _GET)
export const POST = withBusinessContext('instore/config', _POST)
