export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-NOTICE (M30) — customers' money that is not spent yet, for the owner. GET reads it; POST writes one draft reminder. Nothing is sent from here. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { businessToday } from '@/lib/date-au'
import { byAge, draftReminder, lastReminder, REMINDER_TEXT, unusedMoney } from '@/lib/loyalty/unused-money'

const Body = z.object({ message: z.string().trim().min(20).max(300) })
const today = async (b: BusinessContext) => { const { data } = await b.supabase.from('businesses').select('timezone').eq('id', b.businessId).maybeSingle(); return businessToday(data?.timezone as string | null) }

async function _GET(_req: Request, _c: unknown, b: BusinessContext) {
  try {
    const held = await unusedMoney(b.businessId, await today(b)), last = await lastReminder(b.businessId)
    return NextResponse.json({ held: held.slice(0, 500), count: held.length, total_cents: held.reduce((n, h) => n + h.cents, 0), ages: byAge(held, Date.now()), reachable: new Set(held.filter(h => h.customer_id && !h.past_date).map(h => h.customer_id)).size, text: last && !last.sent ? last.message : REMINDER_TEXT, last })
  } catch (e) { console.error('[loyalty/unused]', (e as Error).message); return NextResponse.json({ error: 'These balances could not be read just now. This does not mean there are none.' }, { status: 500 }) }
}
async function _POST(req: Request, _c: unknown, b: BusinessContext) {
  const p = await validateBody(req, Body); if ('error' in p) return p.error
  if (!p.data.message.includes('{balance}')) return NextResponse.json({ error: 'Keep {balance} in the text, so each person sees their own amount.' }, { status: 422 })
  if (/\bexpir|\blose (it|your)|\bforfeit|use it or/i.test(p.data.message)) return NextResponse.json({ error: 'This is their money and it does not run out, so the text cannot say it will.' }, { status: 422 })
  const r = await draftReminder(b.businessId, p.data.message, await today(b))
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: 409 }) : NextResponse.json({ ok: true, ...r })
}
export const GET = withBusinessContext('loyalty/unused', _GET)
export const POST = withBusinessContext('loyalty/unused', _POST)
