export const dynamic = 'force-dynamic'
import { must } from '@/lib/db/saved'
import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { addOrderLine, inUnits, pickWritable, PURCHASE_ORDER_LINE_WRITABLE } from '@/lib/orders/queries'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// LIVE-REPAIR-5 A3 — a line body: addOrderLine / the bulk PATCH write only PURCHASE_ORDER_LINE_WRITABLE.
const LineBody = z.object({
  product_id: zId.nullish(),
  product_name: z.string().nullish(),
}).passthrough()
const LinesPatchBody = z.object({
  lines: z.array(z.object({ id: zId.nullish() }).passthrough()).nullish(),
}).passthrough()

type Params = { params: Promise<{ id: string }> }

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(_req: NextRequest, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ lines: [] })

  const { data: lines, error } = await supabase
    .from('pos_purchase_order_lines')
    .select('*')
    .eq('order_id', id)
    .eq('business_id', bid)
    .order('sort_order')

  if (error?.code === '42P01') return NextResponse.json({ lines: [] })
  return NextResponse.json({ lines: lines ?? [] })
}

async function _POST(req: NextRequest, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'no_business' }, { status: 404 })

  const parsed = await validateBody(req, LineBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data as Record<string, any> // the helper allow-lists the columns
  const line = await addOrderLine(supabase, id, bid, body)
  if (!line) return NextResponse.json({ error: 'insert_failed' }, { status: 500 })
  return NextResponse.json({ line })
}

async function _DELETE(_req: NextRequest, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'no_business' }, { status: 404 })

  must(await supabase.from('pos_purchase_order_lines').delete().eq('order_id', id).eq('business_id', bid), 'pos_purchase_order_lines delete')
  return NextResponse.json({ ok: true })
}

async function _PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'no_business' }, { status: 404 })

  const parsed = await validateBody(req, LinesPatchBody)
  if ('error' in parsed) return parsed.error
  const { lines } = parsed.data
  // M116 — a changed number of cases or price changes the units and the cost of one with it.
  const FIGURES = ['quantity_cases', 'quantity_items', 'unit', 'confirmed_price', 'last_purchase_price']
  const changed = (lines ?? []).filter((l: any) => l.id && FIGURES.some(k => k in l))
  const { data: before, error: beforeErr } = changed.length
    ? await supabase.from('pos_purchase_order_lines').select('id, product_id, ' + FIGURES.join(', ')).eq('order_id', id).eq('business_id', bid).in('id', changed.map((l: any) => l.id))
    : { data: [], error: null }
  if (beforeErr) return NextResponse.json({ error: beforeErr.message }, { status: 500 })
  const figures = new Map<string, Record<string, unknown>>()
  for (const b of (before ?? []) as unknown as Array<Record<string, unknown>>) {
    const l = changed.find((x: any) => x.id === b.id) as Record<string, unknown>
    const done = await inUnits(supabase, bid, { ...b, ...pickWritable(l, FIGURES) }, l.case_size)
    // With no case size known there is no answer in units: an old one must not stay on the line.
    figures.set(String(b.id), { quantity: done.quantity ?? null, unit_cost: done.unit_cost ?? null, total_cost: done.total_cost ?? null })
  }
  const results = await Promise.all(
    (lines ?? []).map((line: any) =>
      supabase.from('pos_purchase_order_lines')
        .update({ ...pickWritable(line, PURCHASE_ORDER_LINE_WRITABLE), ...(figures.get(String(line.id)) ?? {}), updated_at: new Date().toISOString() })
        .eq('id', line.id).eq('business_id', bid).eq('order_id', id)
        .select().single()
    )
  )
  return NextResponse.json({ lines: results.map(r => r.data).filter(Boolean) })
}

export const GET = withErrorCapture('pos/orders/[id]/lines', _GET)
export const POST = withErrorCapture('pos/orders/[id]/lines', _POST)
export const PATCH = withErrorCapture('pos/orders/[id]/lines', _PATCH)
export const DELETE = withErrorCapture('pos/orders/[id]/lines', _DELETE)
