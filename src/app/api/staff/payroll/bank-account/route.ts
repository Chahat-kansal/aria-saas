export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-7 (bar 29) — the business's own bank account for the bank file. The owner only; a change also needs a fresh "it's me". The full number is never sent back. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { teamGate } from '@/lib/staff/team-actor'
import { hasValidStepUp, stepUpRequired } from '@/lib/auth/step-up'
import { bankShown, checkBank, NOT_READY, saveBank } from '@/lib/staff/business-bank'

async function _GET() {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const r = await bankShown(g.actor.businessId)
  return NextResponse.json({ ...r, ...(r.ready ? {} : { why: NOT_READY }) })
}

async function _PUT(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const body = await req.json().catch(() => null) as Record<string, unknown> | null
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Nothing was sent.' }, { status: 400 })
  const typed = checkBank(body)
  if ('why' in typed) return NextResponse.json({ error: typed.why }, { status: 400 })
  // The same confirmation as changing where a person's pay goes (AUTH-HARDEN-1).
  if (!hasValidStepUp(req, g.actor.userId)) return stepUpRequired()
  const saved = await saveBank(g.actor.businessId, g.actor.userId, typed.bank, req)
  if ('refused' in saved) return NextResponse.json({ error: saved.refused }, { status: saved.status })
  return NextResponse.json(await bankShown(g.actor.businessId))
}
export const GET = withErrorCapture('staff/payroll/bank-account', _GET)
export const PUT = withErrorCapture('staff/payroll/bank-account', _PUT)
