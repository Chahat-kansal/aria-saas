export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { logAuditEvent } from '@/lib/audit'
import { hasValidStepUp, stepUpRequired } from '@/lib/auth/step-up'
import { noticeNow } from '@/lib/staff/notices-store'
import { requireOwner } from '@/lib/staff/owner-only'
import { decideMoney, moneyRequests } from '@/lib/staff/self-service'
import { readTeamSettings, saveBankText } from '@/lib/staff/team-settings'
import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * TEAM-2 — the owner confirms or refuses a new bank account, super fund or tax form a staff member entered. Owner only.
 * Saying yes to a bank account or a fund moves money, so it needs the same fresh proof of who is asking as editing it directly.
 */
const Body = z.object({
  staff_id: z.string().max(40).nullish(), what: z.enum(['bank', 'super', 'tax']).nullish(), yes: z.boolean().nullish(), asked_at: z.string().max(40).nullish(),
  text: z.object({ on: z.boolean(), words: z.string().max(400) }).nullish(),
}).passthrough()

async function _GET() {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  const [requests, s] = await Promise.all([moneyRequests(o.business_id), readTeamSettings(o.business_id)])
  return NextResponse.json({ requests, text: s.bank_text })
}
async function _POST(req: Request) {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  if (b.text) { await saveBankText(o.business_id, b.text.on, b.text.words); return NextResponse.json({ ok: true }) }
  if (!b.staff_id || !b.what || typeof b.yes !== 'boolean' || !b.asked_at) return NextResponse.json({ error: 'Nothing to decide.' }, { status: 400 })
  if (b.yes && b.what !== 'tax' && !hasValidStepUp(req, o.user_id)) return stepUpRequired()
  const r = await decideMoney(o.business_id, b.staff_id, b.what, b.yes, b.asked_at)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await logAuditEvent(supabaseAdmin, { businessId: o.business_id, userId: o.user_id, action: 'staff.money_details_decided', resourceType: 'staff_member', resourceId: b.staff_id, request: req, metadata: { what: b.what, confirmed: b.yes, asked_at: b.asked_at } })
  await noticeNow(o.business_id)
  return NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/money-details', _GET)
export const POST = withErrorCapture('staff/money-details', _POST)
