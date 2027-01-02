export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-BOOK (M198) — the owner's deposit settings, what has been paid, and sending one back. Money: the owner's, or a manager's the owner allows. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { mayChange } from '@/lib/accounts/ledger'
import { shopAccount } from '@/lib/payments/shop-stripe'
import { refundDeposit } from '@/lib/bookings/deposit-pay'
import { changeDeposits, loadDeposits } from '@/lib/bookings/deposit-store'
import { leftOn, MAX_PP, MIN_PP, normaliseDeposits, ruleWords, toSendBack, usedCents } from '@/lib/bookings/deposit-rules'

const int = z.number().int()
const Settings = z.object({ mode: z.enum(['off', 'everyone', 'groups']).optional(), per_person_cents: int.min(MIN_PP).max(MAX_PP).optional(), over: int.min(1).max(49).optional(), refund_hours: int.min(0).max(336).optional(), auto_refund: z.boolean().optional(), managers: z.boolean().optional() })
const ONLY = 'Only the owner can change this, or a manager the owner allows.'

async function _GET(_req: Request, _c: unknown, { supabase, userId, businessId: bid }: BusinessContext) {
  const [d, cards, biz] = await Promise.all([loadDeposits(bid), shopAccount(bid), supabase.from('businesses').select('name').eq('id', bid).maybeSingle()])
  if (biz.error) return NextResponse.json({ error: biz.error.message }, { status: 500 })
  const may = await mayChange(userId, bid, d.managers), { deposits, ...settings } = d
  return NextResponse.json({
    settings, may_change: may.ok, owner: may.owner, cards: cards.ok ? { ok: true } : { ok: false, why: cards.why },
    guest_reads: ruleWords(d.per_person_cents * (d.mode === 'groups' ? d.over + 1 : 2), d.refund_hours, (biz.data as { name?: string } | null)?.name ?? 'your shop'),
    deposits: Object.fromEntries(Object.entries(deposits).map(([id, x]) => [id, { code: x.code, cents: x.cents, state: x.state, used: usedCents(x), left: leftOn(x), to_send: toSendBack(x), sent: (x.refund?.state === 'sent' ? x.refund.cents : 0) + (x.outside ?? 0), sending: x.refund?.state === 'sending' }])),
  })
}
async function _PATCH(req: Request, _c: unknown, { userId, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, Settings); if ('error' in parsed) return parsed.error
  const may = await mayChange(userId, bid, (await loadDeposits(bid)).managers)
  if (!may.ok || (parsed.data.managers !== undefined && !may.owner)) return NextResponse.json({ error: ONLY }, { status: 403 })
  await changeDeposits(bid, d => ({ doc: normaliseDeposits({ ...d, ...parsed.data }) })); return NextResponse.json({ ok: true })
}
async function _POST(req: Request, _c: unknown, { userId, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, z.object({ booking_id: z.string().uuid() })); if ('error' in parsed) return parsed.error
  if (!(await mayChange(userId, bid, (await loadDeposits(bid)).managers)).ok) return NextResponse.json({ error: ONLY }, { status: 403 })
  const r = await refundDeposit(bid, parsed.data.booking_id); return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const GET = withBusinessContext('bookings/deposits', _GET)
export const PATCH = withBusinessContext('bookings/deposits', _PATCH)
export const POST = withBusinessContext('bookings/deposits', _POST)
