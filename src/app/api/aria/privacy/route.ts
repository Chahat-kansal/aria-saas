export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { readPrivacySettings, upsertRowFor, settingsFromRow } from '@/lib/aria/privacy/settings'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// WALL 11 — the body is read through a schema. Both switches are optional booleans.
const PrivacyBody = z.object({
  memory_enabled: z.boolean().optional(),
  sensitive_opt_in: z.boolean().optional(),
}).passthrough()

/**
 * PARITY-FEAT-1 P2/P4 (parity A15, H) — the owner's privacy switches for Aria.
 *   GET   → { memory_enabled, memory_paused_at, sensitive_opt_in, incognito_retention_days }
 *   PATCH { memory_enabled?: boolean, sensitive_opt_in?: boolean } → the saved settings.
 * aria_privacy_settings is owner-SELECT RLS only; this writes with the admin client after
 * withBusinessContext's ownership check, scoped to that business.
 */
function out(s: { memoryEnabled: boolean; memoryPausedAt: string | null; sensitiveOptIn: boolean; incognitoRetentionDays: number }) {
  return {
    memory_enabled: s.memoryEnabled,
    memory_paused_at: s.memoryPausedAt,
    sensitive_opt_in: s.sensitiveOptIn,
    incognito_retention_days: s.incognitoRetentionDays,
  }
}

async function _GET(_req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const s = await readPrivacySettings(bid)
  if (!s.readable) return NextResponse.json({ error: 'Your privacy settings could not be read.' }, { status: 500 })
  return NextResponse.json(out(s))
}

async function _PATCH(req: Request, _ctx: unknown, { businessId: bid, userId }: BusinessContext) {
  const parsedBody = await validateBody(req, PrivacyBody)
  if ('error' in parsedBody) return parsedBody.error
  const body = parsedBody.data
  const patch: { memoryEnabled?: boolean; sensitiveOptIn?: boolean } = {}
  if (typeof body?.memory_enabled === 'boolean') patch.memoryEnabled = body.memory_enabled
  if (typeof body?.sensitive_opt_in === 'boolean') patch.sensitiveOptIn = body.sensitive_opt_in
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'memory_enabled or sensitive_opt_in (true/false) required' }, { status: 400 })

  const current = await readPrivacySettings(bid)
  // Never write over a row we could not read: the patch would reset the switches it did not name.
  if (!current.readable) return NextResponse.json({ error: 'Your privacy settings could not be read, so nothing was changed.' }, { status: 500 })
  const row = upsertRowFor(bid, userId, current, patch, new Date().toISOString())
  const { data, error } = await supabaseAdmin
    .from('aria_privacy_settings')
    .upsert(row, { onConflict: 'business_id' })
    .select('memory_enabled, memory_paused_at, memory_sensitive_opt_in, incognito_retention_days')
    .maybeSingle()
  if (error) {
    console.error('[aria/privacy] save failed:', error.message)
    return NextResponse.json({ error: 'Your change was not saved. Try again.' }, { status: 500 })
  }
  return NextResponse.json(out(settingsFromRow(data as Record<string, unknown> | null)))
}

export const GET = withBusinessContext('aria/privacy', _GET)
export const PATCH = withBusinessContext('aria/privacy', _PATCH)
