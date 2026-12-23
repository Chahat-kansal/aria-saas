export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { readDrawerClues } from '@/lib/pos/drawer-detective'

/** POS-2 — which recorded sales could explain a cash count that is off. Reads only; changes nothing. */
async function _GET(req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const q = validateQuery(req, z.object({ session: z.string().uuid(), counted: z.string().regex(/^\d{1,9}$/).optional() }).passthrough())
  if ('error' in q) return q.error
  const { data: session, error } = await supabase.from('pos_cash_sessions').select('id, opened_at, closed_at, opening_float, actual_cash_cents').eq('id', q.params.get('session')!).eq('business_id', businessId).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!session) return NextResponse.json({ error: 'That register was not found.' }, { status: 404 })
  const counted = q.params.get('counted') ?? session.actual_cash_cents
  if (counted == null) return NextResponse.json({ error: 'Count the drawer first.' }, { status: 400 })
  try { return NextResponse.json(await readDrawerClues(supabase, businessId, session, Number(counted))) }
  catch (e) { console.error('[pos/drawer-detective]', (e as Error).message); return NextResponse.json({ error: 'The sales could not be read. Try again.' }, { status: 500 }) }
}
export const GET = withBusinessContext('pos/drawer-detective', _GET)
