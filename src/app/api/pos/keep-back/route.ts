export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { keepBackOn, readKeepBack } from '@/lib/pos/keep-back'

const Query = z.object({ till: z.string().max(4).optional() }).passthrough()

/** POS-2 — items nearly gone that a regular is due to buy. Reads only. `?till=1` leaves the people out: customers can see the till. */
async function _GET(req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const till = qp.params.get('till') === '1'
  const { data: biz, error } = await supabase.from('businesses').select('timezone, enterprise_policies').eq('id', businessId).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const on = keepBackOn(biz?.enterprise_policies)
  if (till && !on) return NextResponse.json({ on, items: [] })
  try {
    const items = await readKeepBack(supabase, businessId, (biz?.timezone as string | null) ?? null)
    return NextResponse.json({ on, items: till ? items.map(i => ({ ...i, people: [] })) : items })
  } catch (e) { console.error('[pos/keep-back]', (e as Error).message); return NextResponse.json({ error: 'The sales could not be read. Try again.' }, { status: 500 }) }
}
export const GET = withBusinessContext('pos/keep-back', _GET)
