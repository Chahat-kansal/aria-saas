export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { groupIncidents, validateStepRecord, type IncidentRow } from '@/lib/security/scam-incident'

// SCAM-QW3 — "I've been scammed" record. OWNER-ONLY (withBusinessContext → owner's business only).
// POST records that the owner did one guided step (timestamped row in audit_logs); GET returns this
// owner's incidents. Aria never contacts anyone or moves money here.

async function _GET(_req: Request, _ctx: unknown, { userId, businessId }: BusinessContext) {
  const { data, error } = await supabaseAdmin
    .from('audit_logs')
    .select('resource_id, created_at, metadata')
    .eq('business_id', businessId)
    .eq('user_id', userId)
    .eq('action', 'security.scam_incident_step')
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) {
    console.error('[security/scam-incident] read failed', error.message)
    return NextResponse.json({ error: 'Could not load your incident record' }, { status: 500 })
  }
  return NextResponse.json({ incidents: groupIncidents((data ?? []) as IncidentRow[]) })
}

async function _POST(req: Request, _ctx: unknown, { userId, businessId }: BusinessContext) {
  const parsed = await validateOptionalBody(req, z.object({ incident_id: z.unknown(), step_id: z.unknown(), scam_type: z.unknown(), reference: z.unknown() }).passthrough())
  if ('error' in parsed) return parsed.error
  const body = parsed.data as Record<string, unknown> | null
  const v = validateStepRecord({
    incidentId: body?.incident_id, stepId: body?.step_id, scamType: body?.scam_type, reference: body?.reference,
  })
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 })

  const { error } = await logAuditEvent(supabaseAdmin, {
    businessId, userId, action: 'security.scam_incident_step', resourceType: 'scam_incident',
    resourceId: v.value.incidentId, request: req,
    metadata: { step_id: v.value.stepId, scam_type: v.value.scamType, reference: v.value.reference },
  })
  if (error) return NextResponse.json({ error: 'Could not save this step — note the time yourself' }, { status: 500 })
  return NextResponse.json({ ok: true, recorded_at: new Date().toISOString() })
}

export const GET = withBusinessContext('security/scam-incident', _GET)
export const POST = withBusinessContext('security/scam-incident', _POST)
