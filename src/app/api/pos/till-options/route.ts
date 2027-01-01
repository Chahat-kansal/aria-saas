export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { readTips } from '@/lib/pos/tips'
import { readAnnounce } from '@/lib/pos/announce'
import { keepBackOn } from '@/lib/pos/keep-back'
import { LABEL_START, readLabelFormat } from '@/lib/pos/scale-label'

/** POS-2 — the owner's choices for the till, kept with the other till policies. Only what is sent changes. */
const starts = z.array(z.string().regex(LABEL_START, 'A label starts with 02, or with 20 to 29.')).max(5)
const Body = z.object({
  tips: z.object({ on: z.boolean(), percents: z.array(z.number().positive().max(100)).min(1).max(3) }).optional(),
  scale_labels: z.object({ on: z.boolean(), price: starts, weight: starts, itemDigits: z.union([z.literal(4), z.literal(5), z.literal(6)]), priceCheck: z.boolean() })
    .refine(l => l.price.length + l.weight.length > 0, 'Enter what your labels start with.').refine(l => !l.price.some(x => l.weight.includes(x)), 'Price labels and weight labels cannot start with the same two digits.').optional(),
  keep_back: z.object({ on: z.boolean() }).optional(),
  /** M95 — the till says it out loud. */
  announce: z.object({ on: z.boolean(), percent: z.number().min(1).max(100) }).optional(),
  /** M107 — may two prices come off one item. */
  price_stack: z.object({ on: z.boolean() }).optional(),
})

const read = async ({ supabase, businessId }: BusinessContext) => {
  const { data, error } = await supabase.from('businesses').select('enterprise_policies').eq('id', businessId).maybeSingle()
  if (error) throw new Error(error.message)
  return ((data?.enterprise_policies as Record<string, unknown> | null) ?? {})
}
const shown = (p: Record<string, unknown>) => ({ tips: readTips(p), scale_labels: readLabelFormat(p), keep_back: { on: keepBackOn(p) }, announce: readAnnounce(p), price_stack: { on: (p.price_stack as { on?: boolean } | undefined)?.on === true } })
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
