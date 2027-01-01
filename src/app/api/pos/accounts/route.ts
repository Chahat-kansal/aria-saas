export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/**
 * MS-BOOK (M103) — trade accounts. GET ?till=1 is the short list a till keeps; GET ?customer=<id> is one statement; GET is the page.
 * Anyone who works the till may take a payment. Opening an account, its limit, a charge without a sale, a credit note and a correction are the owner's, or a manager's the owner allows.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { BillRefused } from '@/lib/pos/open-bills'
import { listAccounts, loadAccounts, mayChange, setAccount, setShop, statement, takePayment, tillAccounts, writeByHand } from '@/lib/accounts/ledger'
import { sendStatement } from '@/lib/accounts/statement-email'

const Query = z.object({ till: z.string().optional(), customer: z.string().optional() }).passthrough()
const cents = z.number().int()
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('payment'), id: z.string().uuid(), customer_id: z.string().uuid(), cents, how: z.enum(['cash', 'card', 'bank']), note: z.string().max(200).nullish() }),
  z.object({ action: z.literal('write'), id: z.string().uuid(), customer_id: z.string().uuid(), type: z.enum(['charge', 'credit', 'adjustment']), cents, why: z.string().max(250) }),
  z.object({ action: z.literal('account'), customer_id: z.string().uuid(), on: z.boolean(), limit_cents: cents.min(0).max(10_000_000), days: cents.min(0).max(120).nullable() }),
  z.object({ action: z.literal('shop'), days: cents.min(0).max(120).optional(), managers: z.boolean().optional() }),
  z.object({ action: z.literal('statement'), customer_ids: z.array(z.string().uuid()).min(1).max(200) }),
])
const ONLY = 'Only the owner can change this, or a manager the owner allows.'

async function _GET(req: Request, _c: unknown, { userId, businessId }: BusinessContext) {
  const q = validateQuery(req, Query); if ('error' in q) return q.error
  if (q.params.get('till')) return NextResponse.json({ accounts: await tillAccounts(businessId), as_of: new Date().toISOString() })
  const id = q.params.get('customer')
  try {
    if (id) return NextResponse.json({ statement: await statement(businessId, id) })
    const { doc, rows } = await listAccounts(businessId), may = await mayChange(userId, businessId, doc.managers)
    return NextResponse.json({ accounts: rows, days: doc.days, managers: doc.managers, may_change: may.ok, owner: may.owner })
  } catch (e) { if (e instanceof BillRefused) return NextResponse.json({ error: e.message }, { status: e.status }); throw e }
}
async function _POST(req: Request, _c: unknown, { userId, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, Body); if ('error' in parsed) return parsed.error
  const b = parsed.data
  try {
    if (b.action === 'payment') return NextResponse.json({ ok: true, owes_cents: await takePayment(bid, { id: b.id, customerId: b.customer_id, cents: b.cents, how: b.how, note: b.note?.trim() || null, user: userId }) })
    const may = await mayChange(userId, bid, (await loadAccounts(bid)).managers)
    // Who else may change money is for the owner alone.
    if (!may.ok || (b.action === 'shop' && b.managers !== undefined && !may.owner)) return NextResponse.json({ error: ONLY }, { status: 403 })
    if (b.action === 'statement') return NextResponse.json({ ok: true, sent: await sendStatement(bid, b.customer_ids) })
    if (b.action === 'write') return NextResponse.json({ ok: true, owes_cents: await writeByHand(bid, { id: b.id, customerId: b.customer_id, type: b.type, cents: b.cents, why: b.why, user: userId }) })
    if (b.action === 'account') await setAccount(bid, userId, b.customer_id, { on: b.on, limit_cents: b.limit_cents, days: b.days })
    else await setShop(bid, { ...(b.days !== undefined ? { days: b.days } : {}), ...(b.managers !== undefined ? { managers: b.managers } : {}) })
    return NextResponse.json({ ok: true })
  } catch (e) { if (e instanceof BillRefused) return NextResponse.json({ error: e.message }, { status: e.status }); throw e }
}
export const GET = withBusinessContext('pos/accounts', _GET)
export const POST = withBusinessContext('pos/accounts', _POST)
