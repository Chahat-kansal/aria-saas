export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zJsonObject } from '@/lib/api/validate'

// M21 — council / agent settings: the owner's priority, the mode, or one agent's config patch.
const CouncilSettingsBody = z.object({
  owner_priority: z.string().nullish(),
  mode: z.string().nullish(),
  agent_type: z.string().nullish(),
  config: zJsonObject.nullish(),
}).passthrough()

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const parsed = await validateOptionalBody(req, CouncilSettingsBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data

  const { owner_priority, mode, agent_type, config } = body
  const targetAgentType = agent_type ?? 'council'

  const { data: existing } = await supabaseAdmin
    .from('agent_settings')
    .select('config')
    .eq('business_id', biz.id)
    .eq('agent_type', targetAgentType)
    .maybeSingle()

  const mergedConfig = {
    ...((existing?.config as Record<string, unknown>) ?? {}),
    ...(config ?? {}),
    ...(owner_priority ? { priority: owner_priority } : {}),
  }

  const updates: Record<string, unknown> = {
    business_id: biz.id,
    agent_type: targetAgentType,
    config: mergedConfig,
    updated_at: new Date().toISOString(),
  }
  if (mode) updates.mode = mode
  if (owner_priority) updates.council_priority = owner_priority

  const { data: result, error } = await supabaseAdmin
    .from('agent_settings')
    .upsert(updates, { onConflict: 'business_id,agent_type' })
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ settings: result })
}

// FIX-ROUND-4B Phase 4 — the Revenue Council page (dashboard/agents loadSettings) has always sent a GET
// here on load, and this route had no GET handler, so every visit logged a 405 in the browser console
// (phone audit rows 29 / T3 "console errors flagged") and the saved mode was never shown. Read-only:
// the signed-in owner's own business (same resolution as PATCH and the sibling /api/agents/council),
// the council row only. `{ settings: null }` when nothing is saved yet.
async function _GET(_req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz, error: bizErr } = await supabase.from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).maybeSingle()
  if (bizErr) console.error('[agents/council/settings] business read failed', bizErr.message)
  if (!biz) return NextResponse.json({ settings: null })

  const { data, error } = await supabaseAdmin
    .from('agent_settings')
    .select('agent_type, mode, council_priority, config, updated_at')
    .eq('business_id', biz.id)
    .eq('agent_type', 'council')
    .limit(1)
    .maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ settings: data ?? null })
}

export const GET = withErrorCapture('agents/council/settings', _GET)
export const PATCH = withErrorCapture('agents/council/settings', _PATCH)
