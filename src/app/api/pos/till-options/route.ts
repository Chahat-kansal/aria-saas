export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { readTips } from '@/lib/pos/tips'

/** POS-2 — the owner's choices for the till, kept with the other till policies. Only what is sent changes. */
const Body = z.object({ tips: z.object({ on: z.boolean(), percents: z.array(z.number().positive().max(100)).min(1).max(3) }).optional() })

const read = async ({ supabase, businessId }: BusinessContext) => {
  const { data, error } = await supabase.from('businesses').select('enterprise_policies').eq('id', businessId).maybeSingle()
  if (error) throw new Error(error.message)
  return ((data?.enterprise_policies as Record<string, unknown> | null) ?? {})
}
const shown = (p: Record<string, unknown>) => ({ tips: readTips(p) })
const _GET = async (_r: Request, _c: unknown, ctx: BusinessContext) => NextResponse.json(shown(await read(ctx)))
async function _PATCH(req: Request, _c: unknown, ctx: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const next = { ...await read(ctx), ...parsed.data }
  const { error } = await ctx.supabase.from('businesses').update({ enterprise_policies: next }).eq('id', ctx.businessId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(shown(next))
}
export const GET = withBusinessContext('pos/till-options', _GET)
export const PATCH = withBusinessContext('pos/till-options', _PATCH)
