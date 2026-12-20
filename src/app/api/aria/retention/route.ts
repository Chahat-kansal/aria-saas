export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { resolveMembership } from '@/lib/access/membership'
import { logAuditEvent } from '@/lib/audit'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { RETENTION_CHOICES, readRetention, retentionPatch, retentionPurgeActive, saveRetention } from '@/lib/aria/privacy/retention'

// PARITY-14+15 P2 (P6) — GET/PATCH the owner's keep-periods. PATCH is owner-only and audit-logged.
const NO_STORE = { 'Cache-Control': 'private, no-store' }
// WALL 11 — the body goes through a schema; retentionPatch then checks the values against the CHECK's choices.
const RetentionBody = z.object({
  chat_days: z.number().nullable().optional(),
  files_days: z.number().nullable().optional(),
  evidence_days: z.number().optional(),
}).passthrough()

async function _GET(_req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const r = await readRetention(businessId)
  if (!r.readable) return NextResponse.json({ error: 'Your keep-periods could not be read.' }, { status: 503, headers: NO_STORE })
  return NextResponse.json({ ...r, choices: RETENTION_CHOICES, purge_active: retentionPurgeActive() }, { headers: NO_STORE })
}

async function _PATCH(req: Request, _ctx: unknown, { businessId, userId }: BusinessContext) {
  const m = await resolveMembership(userId, businessId)
  if (!m?.is_owner) return NextResponse.json({ error: 'Only the business owner can change these.' }, { status: 403, headers: NO_STORE })
  const parsed = await validateBody(req, RetentionBody)
  if ('error' in parsed) return parsed.error
  const p = retentionPatch(parsed.data as Record<string, unknown>)
  if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400, headers: NO_STORE })
  try {
    await saveRetention(businessId, userId, p.cols)
  } catch (e) {
    console.error('[aria/retention]', (e as Error).message)
    return NextResponse.json({ error: 'Your change was not saved. Try again.' }, { status: 500, headers: NO_STORE })
  }
  const { error } = await logAuditEvent(supabaseAdmin, { businessId, userId, action: 'settings.retention_changed', resourceType: 'business', resourceId: businessId, request: req, metadata: p.cols })
  if (error) console.error('[aria/retention] audit log failed:', error)
  const r = await readRetention(businessId)
  return NextResponse.json({ ...r, choices: RETENTION_CHOICES, purge_active: retentionPurgeActive() }, { headers: NO_STORE })
}

export const GET = withBusinessContext('aria/retention', _GET)
export const PATCH = withBusinessContext('aria/retention', _PATCH)
