export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** BEAT-THEM-1 — this shop beside real shops like it, if its owner said yes. Only group figures leave, never a shop's name or its own numbers. No AI call. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { resolveMembership } from '@/lib/access/membership'
import { peerAnswer, setSharing } from '@/lib/aria/similar/peers'

const Body = z.object({ on: z.boolean() })
async function _GET(_req: Request, _c: unknown, { businessId: bid, userId }: BusinessContext) {
  return NextResponse.json(await peerAnswer(bid, !!(await resolveMembership(userId, bid))?.is_owner), { headers: { 'Cache-Control': 'private, no-store' } })
}
async function _POST(req: Request, _c: unknown, { businessId: bid, userId }: BusinessContext) {
  const p = await validateBody(req, Body); if ('error' in p) return p.error
  // The shop's figures are the owner's to give.
  if (!(await resolveMembership(userId, bid))?.is_owner) return NextResponse.json({ error: 'Only the owner can change this.' }, { status: 403 })
  await setSharing(bid, p.data.on); return NextResponse.json({ ok: true })
}
export const GET = withBusinessContext('aria/similar/peers', _GET)
export const POST = withBusinessContext('aria/similar/peers', _POST)
