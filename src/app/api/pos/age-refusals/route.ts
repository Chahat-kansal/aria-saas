export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { isRefusedWhy } from '@/lib/licence/age'
import { recordRefusal } from '@/lib/licence/age-store'

const Body = z.object({ ref: z.string().max(80).nullish(), at: z.string().max(40).nullish(), why: z.string(), items: z.array(z.string()).max(60).nullish(), business_id: z.string().nullish(), note: z.string().max(400).nullish() }).passthrough()

/** M222 — a sale refused at the till. Sent on the side by the till, some time later if it had no signal. */
async function _POST(req: Request, _c: unknown, { userId, businessId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  if (!isRefusedWhy(b.why)) return NextResponse.json({ error: 'Choose why it was refused.' }, { status: 400 })
  if (b.business_id && b.business_id !== businessId) return NextResponse.json({ error: 'That belongs to another shop.' }, { status: 409 })
  // Only a time that has happened, and not long ago: the till keeps a refusal until it can send it.
  const at = b.at ? Date.parse(b.at) : NaN
  const ok = await recordRefusal(businessId, { why: b.why, where: 'till', items: b.items ?? [], note: b.note, performedBy: userId, ref: b.ref, at: at <= Date.now() + 60_000 && at > Date.now() - 60 * 86400_000 ? new Date(at).toISOString() : null })
  return ok ? NextResponse.json({ ok: true }, { status: 201 }) : NextResponse.json({ error: 'That was not saved. Please try again.' }, { status: 500 })
}
export const POST = withBusinessContext('pos/age-refusals', _POST)
