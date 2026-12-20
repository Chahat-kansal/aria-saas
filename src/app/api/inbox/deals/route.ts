export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getThread } from '@/lib/inbox/store'
import { KINDS, STAGES, createDeal, listDeals, stageTotals, updateDeal } from '@/lib/inbox/deals'

/** INBOX-1 P3 — the pipeline: catering / events / large orders / wholesale, linked to conversations and customers. */
async function _GET(_req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const deals = await listDeals(businessId)
  return NextResponse.json({ deals, totals: stageTotals(deals), stages: STAGES, kinds: KINDS })
}

const Create = z.object({
  title: z.string().trim().min(1).max(200),
  kind: z.enum(KINDS),
  value_cents: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
  customer_id: z.string().uuid().nullable().optional(),
  thread_id: z.string().uuid().nullable().optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
})

async function _POST(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const v = await validateBody(req, Create)
  if ('error' in v) return v.error
  // A deal may only point at THIS business's conversation and customer.
  if (v.data.thread_id && !(await getThread(businessId, v.data.thread_id))) return NextResponse.json({ error: 'Conversation not found' }, { status: 400 })
  if (v.data.customer_id) {
    const { data, error } = await supabaseAdmin.from('pos_customers').select('id').eq('id', v.data.customer_id).eq('business_id', businessId).limit(1).maybeSingle()
    if (error) throw new Error('customer check failed: ' + error.message)
    if (!data) return NextResponse.json({ error: 'Customer not found' }, { status: 400 })
  }
  const deal = await createDeal(businessId, { ...v.data, actor: 'owner' })
  return NextResponse.json({ deal })
}

const Patch = z.object({
  id: z.string().uuid(),
  stage: z.enum(STAGES).optional(),
  kind: z.enum(KINDS).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  value_cents: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
})

async function _PATCH(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const v = await validateBody(req, Patch)
  if ('error' in v) return v.error
  const { id, ...patch } = v.data
  const deal = await updateDeal(businessId, id, patch, 'owner')
  if (!deal) return NextResponse.json({ error: 'Deal not found' }, { status: 404 })
  return NextResponse.json({ deal })
}

export const GET = withBusinessContext('inbox/deals', _GET)
export const POST = withBusinessContext('inbox/deals', _POST)
export const PATCH = withBusinessContext('inbox/deals', _PATCH)
