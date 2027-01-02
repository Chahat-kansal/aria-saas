export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { resolveMembership } from '@/lib/access/membership'
import { toAESTEnd, todayAEST } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { applyLabel, endLabel, labelApplies, listLabels, type Label } from '@/lib/team/labels'

/** M148 — labels on one customer that stop on a date: "trial account until 31 March". Ended ones are kept and can be read back. */
type Params = { params: Promise<{ id: string }> | { id: string } }
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const Body = z.object({ name: z.string().trim().min(1).max(40), until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish() })

/** The customer's own business, when this person is its owner or a manager its owner linked. A customer may be in either customer table. */
async function shopOf(id: string): Promise<{ bid: string; userId: string } | NextResponse> {
  const { data: { user } } = await createServerSupabaseClient().auth.getUser()
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
  const gone = NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!UUID.test(id)) return gone
  for (const table of ['customers', 'pos_customers'] as const) {
    const { data, error } = await supabaseAdmin.from(table).select('business_id').eq('id', id).maybeSingle()
    if (error) throw new Error(error.message)
    if (data?.business_id) return (await resolveMembership(user.id, data.business_id as string)) ? { bid: data.business_id as string, userId: user.id } : gone
  }
  return gone
}
const view = (l: Label) => ({ id: l.id, name: l.name, until: l.expires_at, on: labelApplies(l) })

async function _GET(_req: Request, { params }: Params) {
  const { id } = await params, who = await shopOf(id)
  if (who instanceof NextResponse) return who
  const all = (await listLabels({ business_id: who.bid, subject_type: 'customer', subject_id: id, include_expired: true })).map(view)
  return NextResponse.json({ labels: all.filter(l => l.on), past: all.filter(l => !l.on).sort((a, b) => String(b.until).localeCompare(String(a.until))).slice(0, 20) })
}
async function _POST(req: Request, { params }: Params) {
  const { id } = await params
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return NextResponse.json({ error: 'A label needs a short name and, if it ends, a date.' }, { status: 400 })
  const who = await shopOf(id)
  if (who instanceof NextResponse) return who
  const { name, until } = parsed.data, tz = await resolveBusinessTimezone(who.bid)
  if (until && until < todayAEST(tz)) return NextResponse.json({ error: 'That date has passed.' }, { status: 400 })
  // It applies to the end of its last day, on the shop's own clock.
  const label = await applyLabel({ business_id: who.bid, name, subject_type: 'customer', subject_id: id, expires_at: until ? toAESTEnd(until, tz) : null, source: 'owner', created_by: who.userId })
  return label ? NextResponse.json({ label: view(label) }) : NextResponse.json({ error: 'The label was not saved. Try again.' }, { status: 503 })
}
async function _DELETE(req: Request, { params }: Params) {
  const q = validateQuery(req, z.object({ label: z.string().optional() }).passthrough())
  if ('error' in q) return q.error
  const { id } = await params, label = q.data.label ?? ''
  const who = await shopOf(id)
  if (who instanceof NextResponse) return who
  if (!UUID.test(label)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return (await endLabel({ business_id: who.bid, id: label, subject_type: 'customer', subject_id: id })) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'That label had already ended.' }, { status: 409 })
}
export const GET = withErrorCapture('customers/[id]/labels', _GET)
export const POST = withErrorCapture('customers/[id]/labels', _POST)
export const DELETE = withErrorCapture('customers/[id]/labels', _DELETE)
