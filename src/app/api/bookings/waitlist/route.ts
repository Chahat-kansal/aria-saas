export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-BOOK (M199) — the waitlist for staff: who waits, add somebody at the door, offer a table, seated, gone; and the owner's choices. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { resolveMembership } from '@/lib/access/membership'
import { board, finish, join, offer, saveWait } from '@/lib/bookings/waitlist'

const id = z.string().uuid()
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('add'), name: z.string().max(200), phone: z.string().max(30).nullish(), party: z.number().int() }),
  z.object({ action: z.literal('offer'), id }), z.object({ action: z.literal('seated'), id }), z.object({ action: z.literal('left'), id }),
  z.object({ action: z.literal('settings'), on: z.boolean().optional(), mode: z.enum(['ask', 'auto']).optional(), minutes: z.union([z.literal(5), z.literal(10), z.literal(15), z.literal(30), z.literal(60)]).optional() }),
])
async function _GET(_req: Request, _c: unknown, { businessId }: BusinessContext) { return NextResponse.json(await board(businessId)) }
async function _POST(req: Request, _c: unknown, { userId, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, Body); if ('error' in parsed) return parsed.error
  const b = parsed.data
  if (b.action === 'settings') {
    // Texts going out by themselves cost money and go to customers: the owner's choice.
    if (!(await resolveMembership(userId, bid))?.is_owner) return NextResponse.json({ error: 'Only the owner can change this.' }, { status: 403 })
    const { action: _a, ...p } = b; await saveWait(bid, p); return NextResponse.json({ ok: true })
  }
  if (b.action === 'add') { const r = await join(bid, { kind: 'door', name: b.name, phone: b.phone?.trim() || null, party: b.party }); return r.ok ? NextResponse.json({ ok: true, place: r.place }) : NextResponse.json({ error: r.error }, { status: r.status }) }
  if (b.action === 'offer') { const r = await offer(bid, b.id, true); return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status }) }
  return (await finish(bid, b.id, b.action)) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'They are no longer on the list.' }, { status: 409 })
}
export const GET = withBusinessContext('bookings/waitlist', _GET)
export const POST = withBusinessContext('bookings/waitlist', _POST)
