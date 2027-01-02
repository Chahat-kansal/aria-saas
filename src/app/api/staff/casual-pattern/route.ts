export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MB12 — casual staff whose weeks look the same. Owner only. GET: who, with the counts. POST { id }: the owner has looked at it. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { requireOwner } from '@/lib/staff/owner-only'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { FAIR_WORK, markLooked, readRegularCasuals, SAYS } from '@/lib/staff/casual-pattern'

async function _GET() {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  return NextResponse.json({ people: await readRegularCasuals(o.business_id), says: SAYS, link: FAIR_WORK })
}
async function _POST(req: Request) {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  const b = await validateBody(req, z.object({ id: z.string().uuid() }))
  if ('error' in b) return b.error
  const { data, error } = await supabaseAdmin.from('staff_members').select('id').eq('id', b.data.id).eq('business_id', o.business_id).maybeSingle()
  if (error) return NextResponse.json({ error: 'Not saved. Try again.' }, { status: 503 })
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  await markLooked(o.business_id, b.data.id)
  return NextResponse.json({ people: await readRegularCasuals(o.business_id), says: SAYS, link: FAIR_WORK })
}
export const GET = withErrorCapture('staff/casual-pattern', _GET)
export const POST = withErrorCapture('staff/casual-pattern', _POST)
