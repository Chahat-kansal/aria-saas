export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { resolveMembership } from '@/lib/access/membership'
import { logAuditEvent } from '@/lib/audit'
import { supabaseAdmin } from '@/lib/supabase-admin'
import {
  CAPABILITIES, CAPABILITY_LABEL, ROLES, isCapability, MIN_CAP_CENTS, MAX_CAP_CENTS, readCapabilitySettings, saveCapabilitySettings,
  type Capability, type Depth, type Role,
} from '@/lib/aria/capabilities'

/**
 * PARITY-14+15 P2 (P3, P9) — the owner's Aria capability switches and default answer depth per role.
 *   GET   → { capabilities, labels, default_depth, my_role, my_default_depth, readable }
 *   PATCH { capabilities?: {web_search?: bool, …}, default_depth?: {owner?|manager?|staff?: 'quick'|'think'} }
 * PATCH is OWNER-ONLY (a linked manager may read, never change). Every change is written to the audit log.
 */
const Body = z.object({
  capabilities: z.record(z.string(), z.boolean()).optional(),
  default_depth: z.record(z.string(), z.enum(['quick', 'think'])).optional(),
  // FEAT-186 (P5) — the owner's daily AI limit in US cents; null takes it off.
  daily_cap_cents: z.number().int().min(MIN_CAP_CENTS).max(MAX_CAP_CENTS).nullable().optional(),
}).passthrough()

const NO_STORE = { 'Cache-Control': 'private, no-store' }

async function _GET(_req: Request, _ctx: unknown, { businessId, userId }: BusinessContext) {
  const [s, m] = await Promise.all([readCapabilitySettings(businessId), resolveMembership(userId, businessId)])
  const role: Role = m?.is_owner ? 'owner' : m?.role === 'manager' ? 'manager' : 'staff'
  return NextResponse.json({
    capabilities: s.capabilities, labels: CAPABILITY_LABEL, default_depth: s.default_depth,
    my_role: role, my_default_depth: s.default_depth[role], readable: s.readable, daily_cap_cents: s.daily_cap_cents, can_edit: !!m?.is_owner,
  }, { headers: NO_STORE })
}

async function _PATCH(req: Request, _ctx: unknown, { businessId, userId }: BusinessContext) {
  const m = await resolveMembership(userId, businessId)
  if (!m?.is_owner) return NextResponse.json({ error: 'Only the business owner can change these.' }, { status: 403, headers: NO_STORE })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const caps: Partial<Record<Capability, boolean>> = {}
  for (const [k, v] of Object.entries(parsed.data.capabilities ?? {})) if (isCapability(k)) caps[k] = v
  const depth: Partial<Record<Role, Depth>> = {}
  for (const [k, v] of Object.entries(parsed.data.default_depth ?? {})) if ((ROLES as readonly string[]).includes(k)) depth[k as Role] = v
  const cap = parsed.data.daily_cap_cents
  if (Object.keys(caps).length === 0 && Object.keys(depth).length === 0 && cap === undefined) {
    return NextResponse.json({ error: 'Name a capability (' + CAPABILITIES.join(', ') + ') or a role depth to change.' }, { status: 400, headers: NO_STORE })
  }
  try {
    const s = await saveCapabilitySettings(businessId, { capabilities: caps, default_depth: depth, ...(cap !== undefined ? { daily_cap_cents: cap } : {}) })
    const { error } = await logAuditEvent(supabaseAdmin, {
      businessId, userId, action: 'settings.capabilities_changed', resourceType: 'business', resourceId: businessId, request: req,
      metadata: { capabilities: caps, default_depth: depth, ...(cap !== undefined ? { daily_cap_cents: cap } : {}) },
    })
    if (error) console.error('[aria/capabilities] audit log failed:', error)
    return NextResponse.json({ capabilities: s.capabilities, default_depth: s.default_depth, daily_cap_cents: s.daily_cap_cents, readable: true }, { headers: NO_STORE })
  } catch (e) {
    console.error('[aria/capabilities] save failed:', (e as Error).message)
    return NextResponse.json({ error: 'Your change was not saved. Try again.' }, { status: 500, headers: NO_STORE })
  }
}

export const GET = withBusinessContext('aria/capabilities', _GET)
export const PATCH = withBusinessContext('aria/capabilities', _PATCH)
