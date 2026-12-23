export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — the owner approves or declines an early-pay request, records that it has been paid from the business's own bank, or that money which can no longer come off a pay was sorted out another way. Owner only; each decision is logged. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { logAuditEvent } from '@/lib/audit'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { teamGate } from '@/lib/staff/team-actor'
import { decideEarlyPay } from '@/lib/staff/early-pay-store'

const Body = z.object({ action: z.enum(['approve', 'decline', 'paid', 'settled']), how: z.enum(['own_bank', 'cash', 'partner']).optional(), note: z.string().max(200).nullish() })
async function _POST(req: Request, { params }: { params: { id: string } }) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const r = await decideEarlyPay(g.actor.businessId, g.actor.userId, params.id, parsed.data.action, { how: parsed.data.how, note: parsed.data.note })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await logAuditEvent(supabaseAdmin, { businessId: g.actor.businessId, userId: g.actor.userId, action: 'team.early_pay_decided', resourceType: 'early_pay', resourceId: params.id, request: req, metadata: { action: parsed.data.action, how: parsed.data.how ?? null, note: parsed.data.note ?? null } })
  return NextResponse.json({ ok: true, status: r.status })
}
export const POST = withErrorCapture('staff/early-pay/[id]', _POST)
