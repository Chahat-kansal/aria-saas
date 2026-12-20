export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { getCxSession } from '@/lib/cx/get-cx-session'
import { z } from 'zod'
import { validateOptionalBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ product_id: z.string().optional() }).passthrough()

// M21 B6 — called by the installed customer app. customer_id is a dead param (identity comes from the
// session) but is still accepted, so an old cached app keeps working. A missing body is {} as before.
const FavBodySchema = z.object({
  customer_id: zId.nullish(), product_id: zId.nullish(), custom_build: z.record(z.unknown()).nullish(), nickname: z.string().nullish(),
}).passthrough()

type FavBody = { customer_id?: string; product_id?: string; custom_build?: Record<string, unknown>; nickname?: string }

async function resolveCustomerId(bid: string, identityId: string): Promise<string | null> {
  const { data } = await supabaseAdmin
    .from('pos_customers')
    .select('id')
    .eq('business_id', bid)
    .eq('loyalty_identity_id', identityId)
    .is('deleted_at', null)
    .maybeSingle()
  return (data as { id: string } | null)?.id ?? null
}

// GET — session-gated; ?customer_id= is a dead param, IGNORED for identity.
export async function GET(req: Request, { params }: { params: { slug: string } }) {
  const bid = await resolveBusinessId(supabaseAdmin, params.slug)
  if (!bid) return NextResponse.json({ favourites: [] }, { status: 404 })

  const session = await getCxSession(req, bid)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const customerId = await resolveCustomerId(bid, session.identity_id)
  if (!customerId) return NextResponse.json({ favourites: [] })

  const { data, error } = await supabaseAdmin
    .from('cx_favourites')
    .select('id, product_id, custom_build, nickname, created_at')
    .eq('business_id', bid)
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false })

  if (error) return NextResponse.json({ favourites: [] })
  return NextResponse.json({ favourites: data ?? [] })
}

// POST — session-gated; body.customer_id is a dead param, IGNORED for identity.
export async function POST(req: Request, { params }: { params: { slug: string } }) {
  const bid = await resolveBusinessId(supabaseAdmin, params.slug)
  if (!bid) return NextResponse.json({ ok: false }, { status: 404 })

  const session = await getCxSession(req, bid)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bodyParse = await validateOptionalBody(req, FavBodySchema)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as FavBody

  const { product_id, custom_build = {}, nickname } = body
  if (!product_id) return NextResponse.json({ ok: false, error: 'product_id required' }, { status: 400 })

  const customerId = await resolveCustomerId(bid, session.identity_id)
  if (!customerId) return NextResponse.json({ ok: false, error: 'Customer not found' }, { status: 404 })

  const { error } = await supabaseAdmin
    .from('cx_favourites')
    .upsert(
      { business_id: bid, customer_id: customerId, product_id, custom_build, nickname: nickname ?? null },
      { onConflict: 'customer_id,product_id' },
    )

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

// DELETE — session-gated; ?customer_id= is a dead param, IGNORED for identity.
export async function DELETE(req: Request, { params }: { params: { slug: string } }) {
  const bid = await resolveBusinessId(supabaseAdmin, params.slug)
  if (!bid) return NextResponse.json({ ok: false }, { status: 404 })

  const session = await getCxSession(req, bid)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const productId = searchParams.get('product_id') ?? ''
  if (!productId) return NextResponse.json({ ok: false }, { status: 400 })

  const customerId = await resolveCustomerId(bid, session.identity_id)
  if (!customerId) return NextResponse.json({ ok: false, error: 'Customer not found' }, { status: 404 })

  const { error } = await supabaseAdmin
    .from('cx_favourites')
    .delete()
    .eq('business_id', bid)
    .eq('customer_id', customerId)
    .eq('product_id', productId)

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}